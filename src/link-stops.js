// Sound Transit 40_gtfs.zip, Dec 23 2026. Standard patterns in direction 0.
// Platform IDs in both directions, station name.
const shared = [
  ["N23-T2", "N23-T1", "Lynnwood City Center"],
  ["N19-T2", "N19-T1", "Mountlake Terrace"],
  ["N17-T2", "N17-T1", "Shoreline North/185th"],
  ["N15-T2", "N15-T1", "Shoreline South/148th"],
  ["N13-T2", "N13-T1", "Pinehurst"],
  ["990005", "990006", "Northgate"],
  ["990003", "990004", "Roosevelt"],
  ["990001", "990002", "U District"],
  ["99604", "99605", "Univ of Washington"],
  ["99610", "99603", "Capitol Hill"],
  ["1108", "1121", "Westlake"],
  ["455", "565", "Symphony"],
  ["501", "532", "Pioneer Square"],
  ["623", "621", "Int'l Dist/Chinatown"],
];
const south = [
  ["99101", "99260", "Stadium"],
  ["99111", "99256", "SODO"],
  ["99121", "99240", "Beacon Hill"],
  ["55949", "55860", "Mount Baker"],
  ["56039", "55778", "Columbia City"],
  ["56159", "55656", "Othello"],
  ["56173", "55578", "Rainier Beach"],
  ["99900", "99905", "Tukwila Int'l Blvd"],
  ["99904", "99903", "SeaTac/Airport"],
  ["99914", "99913", "Angle Lake"],
  ["S03-T2", "S03-T1", "Kent Des Moines"],
  ["S05-T2", "S05-T1", "Star Lake"],
  ["S07-T2", "S07-T1", "Federal Way Downtown"],
];
const east = [
  ["E01-T2", "E01-T1", "Judkins Park"],
  ["E07-T2", "E07-T1", "Mercer Island"],
  ["E09-T2", "E09-T1", "South Bellevue"],
  ["E11-T2", "E11-T1", "East Main"],
  ["E15-T2", "E15-T1", "Bellevue Downtown"],
  ["E19-T2", "E19-T1", "Wilburton"],
  ["E21-T2", "E21-T1", "Spring District"],
  ["E23-T2", "E23-T1", "BelRed"],
  ["E25-T2", "E25-T1", "Overlake Village"],
  ["E27-T2", "E27-T1", "Redmond Technology"],
  ["E29-T2", "E29-T1", "Marymoor Village"],
  ["E31-T1", "E31-T2", "Downtown Redmond"],
];

export const junction = shared.length - 1;
export const linkStops = { 1: [...shared, ...south], 2: [...shared, ...east] };
