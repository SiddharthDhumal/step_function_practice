exports.handler = async(event)=>{

 if(
    event.policyActive &&
    event.fraudScore < 50
 ){
   return {
      decision:"APPROVED"
   };
 }

 return {
    decision:"REJECTED"
 };
}