const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const points = { from: {lat:47.6062, lon:-122.3321}, to:{lat:47.6101, lon:-122.2015} };
const trip = { units:'kilometers', summary:{length:12.5,time:900}, legs:[{
  shape:'ozsxyAf{pihFwrFoa~F', maneuvers:[{instruction:'Drive east',begin_shape_index:0,end_shape_index:1}]
}] };
async function serve(t, upstream) {
  const { createServer } = await import('../src/server.js');
  const router = upstream && (await import('../src/routing/server.js')).createRouter('http://private:8002', upstream);
  const server = createServer({router}).listen(0,'127.0.0.1');
  t.after(() => { server.close(); server.closeAllConnections(); });
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  const config = await (await fetch(url+'/src/runtime-config.js')).text();
  assert.ok(config.includes('routingEnabled = '+Boolean(router)) && !config.includes('private'));
  return (body=points, signal) => fetch(url+'/api/route',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
}
test('directions disabled by default', async t => assert.equal((await (await serve(t))()).status,503));
test('validates endpoints, normalizes trips and alternatives',async t => {
  let calls=0;
  const post=await serve(t,async (url,opts)=>{
    calls++;
    assert.equal(String(url),'http://private:8002/route');
    assert.deepEqual(JSON.parse(opts.body).locations,Object.values(points));
    return Response.json({trip,alternates:[{trip}]});
  });
  for(const data of [null, {}, {...points,to:{lat:48,lon:-122}}, {...points,from:{lat:'47.5',lon:-122}}]) assert.equal((await post(data)).status,400);
  assert.equal((await post('x'.repeat(2049))).status,413);
  assert.equal(calls,0);
  const response=await post();
  assert.equal(response.headers.get('cache-control'),'no-store');
  const {routes}=await response.json();
  assert.equal(routes.length,2);
  assert.deepEqual(routes[0].geometry.coordinates,[[-122.3321,47.6062],[-122.2015,47.6101]]);
  assert.equal(routes[0].distanceMeters,12500);
  assert.equal(routes[0].durationSeconds,900);
  assert.equal(routes[0].steps[0].instruction,'Drive east');
});
test('stable errors for no route, malformed replies and timeout',async t=>{
  const replies=[Response.json({error_code:442},{status:400}), ...[{shape:'_'},{maneuvers:[{instruction:'Go',begin_shape_index:0,end_shape_index:2}]}].map(change=>Response.json({trip:{...trip,legs:[{...trip.legs[0],...change}]}}))];
  const post=await serve(t,async()=>{if(replies.length)return replies.shift(); throw new DOMException('slow','TimeoutError');});
  for(const status of [422,502,502,504]) assert.equal((await post()).status,status);
});
test('rejects backward or incomplete maneuver coverage',async t=>{
  const ranges=[[[1,1],[0,1]],[[0,0]]];
  const post=await serve(t,async()=>Response.json({trip:{...trip,legs:[{shape:trip.legs[0].shape,
    maneuvers:ranges.shift().map(([begin_shape_index,end_shape_index])=>({instruction:'Drive',begin_shape_index,end_shape_index}))}]}}));
  for(let i=0;i<2;i++) assert.equal((await post()).status,502);
});

test('bad POST request target returns 400 and the server remains available',{timeout:3000},async t=>{
  const {createServer}=await import('../src/server.js');
  const server=createServer().listen(0,'127.0.0.1');
  t.after(()=>{server.close();server.closeAllConnections();});
  await once(server,'listening');
  const req=require('node:http').request({host:'127.0.0.1',port:server.address().port,path:'//[',method:'POST'});
  req.end();
  const [reply]=await once(req,'response');
  reply.resume();
  assert.equal(reply.statusCode,400);
  assert.equal((await fetch('http://127.0.0.1:'+server.address().port+'/')).status,200);
});

test('profile allowlist, bounded sequential work and partial failures',async t=>{
  const calls=[];
  let busy=false;
  const post=await serve(t,async (_,opts)=>{
    assert.equal(busy,false); busy=true;
    const body=JSON.parse(opts.body);
    calls.push(body);
    await new Promise(resolve=>setImmediate(resolve)); busy=false;
    if(body.costing_options.auto.use_tolls===0) throw Error('down');
    return Response.json({trip});
  });
  for(const profiles of [[],['bogus'],['__proto__'],['winter'],['fastest','fastest'],['fastest','ferries','tolls']]) {
    assert.equal((await post({...points,profiles})).status,400);
  }
  assert.equal(calls.length,0);
  for(const profiles of [['fastest','shortest'],['highways','ferries'],['tolls','fastest']]) {
    const data=await (await post({...points,profiles,paved:true})).json();
    assert.deepEqual(data.routes.map(r=>r.profile),profiles.filter(x=>x!=='tolls'));
    if(profiles.includes('tolls')) assert.deepEqual(data.failures,[{profile:'tolls',error:'unavailable'}]);
  }
  assert.deepEqual(calls.slice(0,5).map(c=>c.costing_options.auto),[{}, {shortest:true},{use_highways:0},{use_ferry:0},{use_tolls:0}].map(x=>({...x,exclude_unpaved:true})));
});

test('disconnect cancels work and frees a slot', {timeout:5000},async t=>{
  let started=0;
  const full=Promise.withResolvers(), released=Promise.withResolvers();
  const post=await serve(t,async (_, {signal})=>{
    if(++started===4) full.resolve();
    if(started>4) return Response.json({trip});
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>{released.resolve();reject(signal.reason);}));
  });
  const controller=new AbortController();
  const pending=Array.from({length:4},()=>post(points,controller.signal).catch(e=>e.name));
  await full.promise;
  assert.equal((await post()).status,429);
  controller.abort(); await Promise.all(pending); await released.promise;
  assert.equal((await post()).status,200);
});
