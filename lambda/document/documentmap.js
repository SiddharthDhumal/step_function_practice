exports.handler = async (event) => {

    console.log("Processing document:", event);

    return {
        documentName: event,
        status: "PROCESSED"
    };
};