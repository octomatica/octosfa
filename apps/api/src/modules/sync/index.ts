// Module `sync`: mobile pull and outbox push (slice 1, RFC-1); the device clock header of mobile
// requests (RFC-1 «Время»).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
export {
  DEVICE_TIME_HEADER,
  isDeviceTime,
  noteDeviceTime,
  optionalDeviceTime,
  requiredDeviceTime,
} from "./device-time.ts";
