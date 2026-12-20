// Prints which of the two command-string helpers the installed execa exports.
const m = await import("execa");
console.log(JSON.stringify({ execaCommand: typeof m.execaCommand, parseCommandString: typeof m.parseCommandString }));
