/**
 * Single source of truth for the Slack channel IDs we reference — mostly
 * channels we post to, but also ones we only read (`bonbude`, whose membership
 * events drive crew card privileges). Add new channels here rather than
 * hardcoding IDs in individual route handlers.
 */
export enum SlackChannel {
  dev = 'C93K75X61',
  bandbewerbungen = 'C3U99AB54',
  wiki = 'C03F5E07Z',
  booking = 'C3KKL3727',
  vorstand = 'G03HP9QM2',
  dj = 'C0491HCU5G9',
  lager = 'C03LJF6P36E',
  bookingmails = 'C06M4CM6D99',
  infomails = 'C08CGJ5BLAF',
  crewcards = 'C0965QS6763',
  zuschuesse = 'C030FV86XKR',
  awareness = 'C0BBMK391F1',
  bonbude = 'C0BKU2WSN7K',
  spuelmobil = 'CHEU9SS48',
}
