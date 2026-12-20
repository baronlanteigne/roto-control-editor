// ROTO-CONTROL's 83 colours (index 0–82): RGB, and the text colour that reads on it.
// Serial API spec v1.3, Appendix A (entry 47 fixed: the PDF prints the letter O for a zero).
// How they look on Roto's screens and LEDs differs: src/looks-default.js has that, matched by eye.

const SPEC = [
  '#FF94A0 B', '#FFA527 B', '#D39925 B', '#FFF477 B', '#C6FB00 B', '#1BFF2D B', '#26FFA2 B', '#5FFFDF B', '#90C5F6 B', '#5780DB B',
  '#97A7F6 B', '#E06CDB B', '#ED539A B', '#FFFFF6 B', '#FF3634 B', '#FF6C02 B', '#9E6248 B', '#FFF032 B', '#8CFF63 B', '#3FC300 B',
  '#00BFA8 B', '#19E9F6 B', '#10A4E5 B', '#007DB9 B', '#8D6CDB B', '#BD77BF B', '#FF39CC B', '#D8D0C8 B', '#EC6856 B', '#FFA36F B',
  '#DBAD6D B', '#F6FFA7 B', '#DAE492 B', '#C1D06F B', '#A1C488 B', '#DCFDD9 B', '#D4F1EF B', '#C0C1DA B', '#D4BBDB B', '#B498DC B',
  '#EDDCD9 B', '#AFA9A3 B', '#EE9286 B', '#BE8252 B', '#9E8366 B', '#C6BA65 B', '#ACBE00 B', '#81B04A B', '#8DC2B3 B', '#A1B3BD B',
  '#8AA5BF B', '#8893C4 B', '#AB95AE B', '#C69FB7 B', '#C37190 B', '#7F7B76 B', '#B53331 W', '#AF512F W', '#764F3E W', '#E3C300 W',
  '#8A961D W', '#569F2F W', '#0A9C88 W', '#24637F W', '#1B2F90 W', '#30529C W', '#654BA6 W', '#A94BA6 W', '#D32E6A W', '#3E3C39 W',
  '#101010 W', '#FF0000 W', '#00FF00 B', '#FFFF00 B', '#0000F6 W', '#FF00F6 W', '#00FFF6 B', '#840000 W', '#848000 B', '#008000 W',
  '#00807B B', '#00007B W', '#84007B W',
];

export const PALETTE = SPEC.map((s) => {
  const [rgb, t] = s.split(' ');
  return { rgb, text: t === 'W' ? 'white' : 'black' };
});

const PICKER_COLUMNS = 14;
/** Where colour i sits in the stock picker: 14 columns, filled row by row. */
export const pickerCell = (i) => ({ row: Math.floor(i / PICKER_COLUMNS), column: i % PICKER_COLUMNS });
