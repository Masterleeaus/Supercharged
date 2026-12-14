// Internal mutation metadata. Mark only a no-op established under the same
// tenant transaction and row lock. Symbol metadata never crosses the JSON API.
const unchanged = Symbol('unchangedBusinessRow');
export function unchangedBusinessRow(row) {
 Object.defineProperty(row, unchanged, {value:true});
 return row;
}
export function isUnchangedBusinessRow(row) {
 return row?.[unchanged] === true;
}
