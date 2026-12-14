import { EventEmitter } from "node:events";

const emitter = new EventEmitter();
emitter.setMaxListeners(100);

export function publishChange() { emitter.emit("change", Date.now()); }
export function subscribeChange(listener: (timestamp: number) => void) {
  emitter.on("change", listener);
  return () => emitter.off("change", listener);
}
