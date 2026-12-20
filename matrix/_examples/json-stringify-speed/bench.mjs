// Not a bug: a measurement. MATRIX_PARAM is the number of objects. Prints the time and the size of the result.
const n = Number(process.env.MATRIX_PARAM);
const rows = Array.from({ length: n }, (_, i) => ({ id: i, name: `item-${i}`, ok: i % 2 === 0 }));
const t0 = performance.now();
const text = JSON.stringify(rows);
console.log(JSON.stringify({ ms: Math.round((performance.now() - t0) * 10) / 10, bytes: text.length }));
