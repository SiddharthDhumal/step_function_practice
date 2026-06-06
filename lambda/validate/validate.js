exports.handler = async (event) =>{
      
    if(event.amount <=0){
         throw new Error("Amount should be greater than 0");
    }

    return {
        valid: true
    };
}