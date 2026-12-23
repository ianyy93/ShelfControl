export const categories = ["Vegetables","Fruits","Meat & Seafood","Dairy & Eggs","Frozen Entrées & Prepared Meals","Noodles & Dry Staples","Canned & Preserved Foods","Seasonings & Sauces","Beverages","Snacks & Treats","Household","Dog Supplies","Other"] as const;
export type Category = typeof categories[number];
export type Policy = "weekly" | "reserve" | "manual";
export type Batch = {id:string; quantity:number|null; unit:string; location:string; label:string; expires?:string; bought?:string; purchaseId?:string; tags:string[]; legacy?:unknown; mealEstimate?:number};
export type Item = {id:string; name:string; category:Category; unit:string; policy:Policy; reserve:number; mealsPerUnit?:number; batches:Batch[]; shopping:number; shoppingUnit?:string; notes?:string; legacy?:unknown};
export type PurchaseLine = {id:string; itemId:string; name:string; category:Category; purchased:number; purchaseUnit:string; totalPrice?:number; inventoryQuantity:number|null; inventoryUnit:string; location:string; label:string; expires?:string; tags:string[]};
export type Purchase = {id:string; store:string; date:string; receiptRef?:string; source:"manual"|"gemini"|"assistant"; lines:PurchaseLine[]};
export type History = {id:string; date:string; description:string};
export type State = {revision:number; items:Item[]; purchases:Purchase[]; history:History[]; plannedMeals:number; plannedSoups:number; nextShop:string};
export const id=()=>crypto.randomUUID();
export const today=()=>new Date().toLocaleDateString("en-CA");
export const normal=(s:string)=>s.trim().toLowerCase();
const aliases:Record<string,string>={pc:"pcs",piece:"pcs",pieces:"pcs",each:"pcs",ea:"pcs",count:"pcs",grams:"g",kilograms:"kg",litres:"l",liters:"l",millilitres:"ml",milliliters:"ml",cans:"can",packs:"pack",bags:"bag",heads:"head",bunches:"bunch",bottles:"bottle",cartons:"carton"};
export const unit=(s:string)=>aliases[normal(s)]||normal(s);
const factors:Record<string,[string,number]>={g:["weight",1],kg:["weight",1000],lb:["weight",453.59237],oz:["weight",28.349523125],ml:["volume",1],l:["volume",1000]};
export function convert(n:number,from:string,to:string):number|null {
 if(!Number.isFinite(n)||n<0)return null;
 const a=unit(from),b=unit(to);
 if(a===b&&a)return n;
 const f=factors[a],t=factors[b];return f&&t&&f[0]===t[0]?n*f[1]/t[1]:null;
}
export function categoryFromLegacy(c:string):Category {
 const m:Record<string,Category>={vegetables:"Vegetables",fruits:"Fruits",produce:"Other",soup:"Other",noodles:"Noodles & Dry Staples",seasoning:"Seasonings & Sauces",pantry:"Other",frozen:"Frozen Entrées & Prepared Meals",snacks:"Snacks & Treats"};
 return categories.find(x=>normal(x)===normal(c))||m[normal(c)]||"Other";
}
export function defaultPolicy(c:Category):Policy {
 return ["Vegetables","Meat & Seafood","Fruits"].includes(c)?"weekly":["Dairy & Eggs","Household","Dog Supplies","Noodles & Dry Staples","Canned & Preserved Foods","Seasonings & Sauces","Frozen Entrées & Prepared Meals"].includes(c)?"reserve":"manual";
}
export function usable(b:Batch,on:string){return !b.expires||b.expires>=on;}
export function stock(item:Item,on?:string,excludeSoup=false){let qty=0,unknown=0;for(const b of item.batches){if(on&&!usable(b,on)||excludeSoup&&b.tags.includes("soup"))continue;const n=b.quantity===null?null:convert(b.quantity,b.unit,item.unit);if(n===null)unknown++;else qty+=n;}return {quantity:qty,unknown};}
export function coverage(items:Item[],category:Category,on:string){
 let meals=0,unknown=0;for(const i of items.filter(x=>x.category===category&&x.policy==="weekly")){
  for(const b of i.batches){if(!usable(b,on)||b.tags.includes("soup"))continue;const q=b.quantity===null?null:convert(b.quantity,b.unit,i.unit);if(b.mealEstimate!==undefined)meals+=b.mealEstimate;else if(q===null||i.mealsPerUnit===undefined)unknown++;else meals+=q*i.mealsPerUnit;}
 }return {meals,unknown};
}
export function recommendations(s:State,on:string){
 const weekly=(["Vegetables","Meat & Seafood"] as Category[]).map(category=>{const v=coverage(s.items,category,on);return {category,...v,target:s.plannedMeals,gap:Math.max(0,s.plannedMeals-v.meals)};});
 const reserves=s.items.filter(i=>i.policy==="reserve"&&i.reserve>0).map(i=>({item:i,...stock(i,on,true)})).filter(x=>x.quantity<x.item.reserve).map(x=>({...x,gap:Math.max(0,x.item.reserve-x.quantity)}));
 const soups=s.items.flatMap(i=>i.batches.filter(b=>b.tags.includes("soup")&&usable(b,on)).map(b=>({item:i,batch:b})));
 return {weekly,reserves,soups,expiring:s.items.flatMap(i=>i.batches.filter(b=>b.expires&&b.expires<=s.nextShop).map(b=>({item:i,batch:b})))};
}
function assert(ok:unknown,msg:string):asserts ok {if(!ok)throw Error(msg);}
function positive(n:number){return Number.isFinite(n)&&n>0;}
function slug(s:string){return normal(s).replace(/\s+/g," ");}
export function purchaseFingerprint(p:Purchase){
 const ref=p.receiptRef?.trim();if(ref)return JSON.stringify([slug(p.store),p.date,ref.toLowerCase()]);
 return JSON.stringify([slug(p.store),p.date,p.lines.map(l=>[slug(l.name),l.purchased,unit(l.purchaseUnit),l.totalPrice??null]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))]);
}
export function validatePurchase(p:Purchase,s:State){
 assert(p.store.trim()&&/^\d{4}-\d{2}-\d{2}$/.test(p.date),"Enter a store and purchase date.");
 assert(p.lines.length,"Add at least one item.");
 assert(!s.purchases.some(x=>x.id===p.id||purchaseFingerprint(x)===purchaseFingerprint(p)),"Possible duplicate purchase. Review the purchase history before adding it again.");
 assert(new Set(p.lines.map(l=>l.id)).size===p.lines.length,"Duplicate line identifier.");
 for(const l of p.lines){
  assert(l.name.trim()&&positive(l.purchased)&&l.purchaseUnit.trim(),"Each line needs a name and positive purchase quantity.");
  assert(l.totalPrice===undefined||Number.isFinite(l.totalPrice)&&l.totalPrice>=0,"Price must be nonnegative.");
  assert(l.inventoryQuantity===null||positive(l.inventoryQuantity)&&l.inventoryUnit.trim(),"Inventory needs a positive quantity or explicitly unknown.");
  const existing=s.items.find(i=>i.id===l.itemId);
  if(existing&&l.inventoryQuantity!==null)assert(convert(l.inventoryQuantity,l.inventoryUnit,existing.unit)!==null,"Inventory units do not match "+existing.name+". Choose a compatible unit or leave the quantity unknown.");
 }
}
export function recordPurchase(s:State,p:Purchase):State {
 validatePurchase(p,s);const out=structuredClone(s);
 for(const l of p.lines){
  let item=out.items.find(i=>i.id===l.itemId);
  if(!item){assert(!out.items.some(i=>slug(i.name)===slug(l.name)),"Match the existing item: "+l.name);item={id:l.itemId,name:l.name.trim(),category:l.category,unit:unit(l.inventoryUnit||l.purchaseUnit),policy:defaultPolicy(l.category),reserve:0,shopping:0,batches:[]};out.items.push(item);}
  const n=l.inventoryQuantity===null?null:convert(l.inventoryQuantity,l.inventoryUnit,item.unit);
  assert(l.inventoryQuantity===null||n!==null,"Incompatible inventory unit.");
  item.batches.push({id:l.id,quantity:n,unit:item.unit,location:l.location||"Unassigned",label:l.label,expires:l.expires,bought:p.date,purchaseId:p.id,tags:l.tags});
  if(item.shopping>0&&n!==null){const purchasedForList=convert(n,item.unit,item.shoppingUnit||item.unit);if(purchasedForList!==null)item.shopping=Math.max(0,item.shopping-purchasedForList);}
 }
 out.purchases.push(structuredClone(p));out.history.push({id:p.id,date:p.date,description:"Recorded "+p.lines.length+" item(s) from "+p.store});out.revision++;return out;
}
export function changeBatch(s:State,itemId:string,batchId:string,op:{kind:"consume";quantity:number|null}|{kind:"split";quantity:number;label:string;location:string;newId:string}|{kind:"move";location:string}|{kind:"resolve";quantity:number;unit:string}):State{
 const out=structuredClone(s),i=out.items.find(i=>i.id===itemId);assert(i,"Item not found");const b=i.batches.find(b=>b.id===batchId);assert(b,"Batch no longer exists.");
 if(op.kind==="consume"){if(op.quantity===null){i.batches=i.batches.filter(x=>x.id!==b.id);}else{assert(b.quantity!==null&&positive(op.quantity)&&op.quantity<=b.quantity,"Choose an amount within the remaining batch.");if(op.quantity===b.quantity)i.batches=i.batches.filter(x=>x.id!==b.id);else{if(b.mealEstimate!==undefined)b.mealEstimate*=1-op.quantity/b.quantity;b.quantity-=op.quantity;}}}
 if(op.kind==="split"){assert(b.quantity!==null&&positive(op.quantity)&&op.quantity<b.quantity,"Split an amount smaller than the batch.");const old=b.quantity;const newBatch={...b,id:op.newId,quantity:op.quantity,label:op.label,location:op.location};if(b.mealEstimate!==undefined){newBatch.mealEstimate=b.mealEstimate*op.quantity/old;b.mealEstimate-=newBatch.mealEstimate;}b.quantity-=op.quantity;i.batches.push(newBatch);}
 if(op.kind==="move"){assert(op.location.trim(),"Choose a location.");b.location=op.location;}
 if(op.kind==="resolve"){const n=convert(op.quantity,op.unit,i.unit);assert(b.quantity===null&&n!==null&&positive(n),"Choose a positive quantity in the item's unit.");b.quantity=n;b.unit=i.unit;}
 out.revision++;out.history.push({id:id(),date:today(),description:op.kind+" "+i.name});return out;
}
export function migrateLegacy(raw: any):Item{
 const category=categoryFromLegacy(raw.category||"Other");
 const entries=Array.isArray(raw.inventoryEntries)?raw.inventoryEntries:undefined;
 const batches:Batch[]=entries?entries.map((e:any)=>{
  // The legacy quantity is package count, and amount is per package;
  // do not treat package count as measured contents unless the unit is explicit.
  const hasAmount=typeof e.amount==="number"&&e.amount>0;
  const validCount=typeof e.quantity==="number"&&Number.isFinite(e.quantity)&&e.quantity>=0;
  const oldUnit=unit(e.unit||raw.unit||"");
  const measured=["pcs","g","kg","lb","oz","ml","l"].includes(oldUnit);
  return {id:e.id||id(),quantity:validCount?(hasAmount?e.quantity*e.amount:measured&&oldUnit!=="pcs"?null:e.quantity):null,unit:hasAmount?oldUnit:measured&&oldUnit!=="pcs"?"package":oldUnit||"package",location:e.location||"Unassigned",label:e.label||"",expires:e.expiryDate||undefined,bought:e.dateBought||e.dateAdded||undefined,tags:[...new Set<string>([...(e.tags||[]),...(normal(raw.category||"")==="soup"?["soup"]:[])])],legacy:structuredClone(e)};
 }):(Number(raw.inventoryQuantity)>0?[{id:id(),quantity:null,unit:unit(raw.unit||"package"),location:raw.location||"Unassigned",label:"Legacy quantity needs review",tags:[],legacy:{quantity:raw.inventoryQuantity,unit:raw.unit}}]:[]);
 const chosen=batches.find(b=>b.quantity!==null)?.unit||unit(raw.unit||"package");
 return {id:raw.id||id(),name:raw.name||"Unnamed item",category,unit:chosen,policy:raw.restockPolicy==="essential"?"reserve":"manual",reserve:0,shopping:Number(raw.shoppingQuantity)||0,shoppingUnit:unit(raw.unit||"package"),notes:raw.notes,batches,legacy:structuredClone(raw)};
}
