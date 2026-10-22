// The start of the flow by the host clock: server_check.js looks only at visits started after it
// (less a minute of skew between the host and the emulator).
output.since = new Date().toISOString();
