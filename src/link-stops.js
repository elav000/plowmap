// Sound Transit 40_gtfs.zip, Dec 23 2026. Standard patterns in direction 0.
// Platform IDs in both directions, station name, parent station ID.
const shared = [
  ["N23-T2", "N23-T1", "Lynnwood City Center", "N23"],
  ["N19-T2", "N19-T1", "Mountlake Terrace", "N19"],
  ["N17-T2", "N17-T1", "Shoreline North/185th", "N17"],
  ["N15-T2", "N15-T1", "Shoreline South/148th", "N15"],
  ["N13-T2", "N13-T1", "Pinehurst", "N13"],
  ["990005", "990006", "Northgate", "N11"],
  ["990003", "990004", "Roosevelt", "N09"],
  ["990001", "990002", "U District", "N07"],
  ["99604", "99605", "University of Washington", "N05"],
  ["99610", "99603", "Capitol Hill", "N03"],
  ["1108", "1121", "Westlake", "C03"],
  ["455", "565", "Symphony", "C05"],
  ["501", "532", "Pioneer Square", "C07"],
  ["623", "621", "Int'l Dist / Chinatown", "C09"],
];
const south = [
  ["99101", "99260", "Stadium", "C13"],
  ["99111", "99256", "SODO", "C15"],
  ["99121", "99240", "Beacon Hill", "C19"],
  ["55949", "55860", "Mount Baker", "C23"],
  ["56039", "55778", "Columbia City", "C25"],
  ["56159", "55656", "Othello", "C27"],
  ["56173", "55578", "Rainier Beach", "C29"],
  ["99900", "99905", "Tukwila International Blvd", "C35"],
  ["99904", "99903", "SeaTac/Airport", "C37"],
  ["99914", "99913", "Angle Lake", "S01"],
  ["S03-T2", "S03-T1", "Kent Des Moines", "S03"],
  ["S05-T2", "S05-T1", "Star Lake", "S05"],
  ["S07-T2", "S07-T1", "Federal Way Downtown", "S07"],
];
const east = [
  ["E01-T2", "E01-T1", "Judkins Park", "E01"],
  ["E07-T2", "E07-T1", "Mercer Island", "E07"],
  ["E09-T2", "E09-T1", "South Bellevue", "E09"],
  ["E11-T2", "E11-T1", "East Main", "E11"],
  ["E15-T2", "E15-T1", "Bellevue Downtown", "E15"],
  ["E19-T2", "E19-T1", "Wilburton", "E19"],
  ["E21-T2", "E21-T1", "Spring District", "E21"],
  ["E23-T2", "E23-T1", "BelRed", "E23"],
  ["E25-T2", "E25-T1", "Overlake Village", "E25"],
  ["E27-T2", "E27-T1", "Redmond Technology", "E27"],
  ["E29-T2", "E29-T1", "Marymoor Village", "E29"],
  ["E31-T1", "E31-T2", "Downtown Redmond", "E31"],
];

export const junction = shared.length - 1;
export const linkStops = { 1: [...shared, ...south], 2: [...shared, ...east] };

export const linkStations = new Map();
for (const [line, stops] of Object.entries(linkStops)) {
  for (const [a, b, name, parent] of stops) {
    const station = linkStations.get(parent) || { name, lines: [] };
    station.lines.push(Number(line));
    for (const id of [a, b, parent]) linkStations.set(id, station);
  }
}
