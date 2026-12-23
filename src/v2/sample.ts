import type {State,Item,Category,Batch,Purchase} from './domain';
const next=new Date();next.setDate(next.getDate()+7);const date=next.toLocaleDateString("en-CA");
const b=(id:string,quantity:number,unit:string,location:string,label="",tags:string[]=[]):Batch=>({id,quantity,unit,location,label,tags});
const item=(id:string,name:string,category:Category,unit:string,batches:Batch[],policy:Item["policy"],reserve=0,mealsPerUnit?:number,shopping=0):Item=>({id,name,category,unit,batches,policy,reserve,mealsPerUnit,shopping});
export const sample:State={revision:0,plannedMeals:5,plannedSoups:1,nextShop:date,purchases:[],history:[],items:[
 item("cabbage","Napa cabbage","Vegetables","head",[b("cab1",1,"head","Main floor refrigerator")],"weekly",0,2),
 item("broccoli","Broccoli","Vegetables","head",[b("bro1",0.5,"head","Main floor refrigerator")],"weekly",0,2),
 item("chops","Pork chops","Meat & Seafood","pcs",[b("pc1",4,"pcs","Basement freezer","4 chops · stir fry"),b("pc2",5,"pcs","Basement freezer","5 chops · braise")],"weekly",0,0.25),
 item("bones","Pork neck bones","Meat & Seafood","kg",[b("bone1",0.7,"kg","Main floor refrigerator","Soup this week",["soup"])],"weekly"),
 item("carrots","Carrots","Vegetables","pcs",[b("car1",2,"pcs","Main floor refrigerator","Soup this week",["soup"])],"weekly",0,0.5),
 item("noodles","Instant noodles","Noodles & Dry Staples","pack",[b("noo1",4,"pack","Main floor pantry")],"reserve",6),
 item("beans","Canned beans","Canned & Preserved Foods","can",[b("bean1",2,"can","Main floor pantry")],"reserve",3),
 item("dumplings","Frozen dumplings","Frozen Entrées & Prepared Meals","bag",[b("dum1",1,"bag","Basement freezer")],"reserve",2),
 item("detergent","Laundry detergent","Household","bottle",[],"reserve",1,undefined,1),
 item("snacks","Potato chips","Snacks & Treats","bag",[],"manual")
]};
export const sampleReceipt:Purchase={id:"demo-receipt-1",store:"Sample grocery store",date:new Date().toLocaleDateString("en-CA"),receiptRef:"DEMO-001",source:"gemini",lines:[
 {id:"demo-line-1",itemId:"cabbage",name:"Napa cabbage",category:"Vegetables",purchased:1,purchaseUnit:"head",inventoryQuantity:1,inventoryUnit:"head",location:"Main floor refrigerator",label:"",totalPrice:3.99,tags:[]},
 {id:"demo-line-2",itemId:"chops",name:"Pork chops",category:"Meat & Seafood",purchased:1,purchaseUnit:"tray",inventoryQuantity:null,inventoryUnit:"pcs",location:"Unassigned",label:"Count chops before freezing",totalPrice:14.99,tags:[]}
]};
