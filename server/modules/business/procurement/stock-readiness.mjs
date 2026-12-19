import {quantity,quantityText,requireIds,id} from './validation.mjs';
// Behavioral reference: donor inventory/runtime/reorder-recommendations.mjs and domain/supply.ts.
// A recorded threshold is not a target stock level or a purchase authorization.
export function reorderPreview(row){
 requireIds(row.companyId,row.id);
 const onHand=quantity(row.quantity),threshold=quantity(row.reorderLevel);
 return Object.freeze({status:onHand<=threshold?'review_replenishment':'sufficient_recorded_stock',
  shortfallToThreshold:quantityText(Math.max(0,threshold-onHand)),targetStock:null,
  purchaseAuthorized:false,automaticOrderAuthorized:false});
}
export function materialAvailability(line,stock){
 requireIds(line.companyId,line.id);
 if(!Array.isArray(stock))throw TypeError('Invalid inventory snapshot');
 const clean=v=>typeof v==='string'?v.trim().toLowerCase():'';
 if(!line.unitLabel||!clean(line.unitLabel))return {status:'unit_unconfirmed',inventoryId:null,available:null,shortfall:null,reservationAuthorized:false};
 const scoped=stock.filter(row=>{if(row.companyId!==line.companyId||!id(row.id))throw Error('Inventory scope mismatch');return true;});
 const sku=clean(line.sku),unit=clean(line.unitLabel);
 const matches=scoped.filter(row=>clean(row.unitLabel)===unit&&(sku?clean(row.sku)===sku:clean(row.name)===clean(line.name)));
 if(matches.length!==1)return {status:matches.length?'ambiguous_match':'no_matching_record',inventoryId:null,available:null,shortfall:null,reservationAuthorized:false};
 const row=matches[0],available=quantity(row.quantity),needed=quantity(line.quantity,true);
 return {status:available>=needed?'recorded_stock_sufficient':'recorded_stock_shortfall',inventoryId:row.id,available:quantityText(available),shortfall:quantityText(Math.max(0,needed-available)),reservationAuthorized:false};
}
