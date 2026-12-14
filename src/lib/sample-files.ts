import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export const sampleFiles = {
  "sample-protocol.txt": "菌落 PCR 记录模板\n日期,克隆编号,引物,预期条带(bp),实际条带(bp),对照,备注\n,,,,,,\n",
  "sample-parameters.csv": "parameter,value,unit,notes\nVmax,,umol/min,example only\nKm,,mM,example only\n",
  "sample-bom.csv": "item,specification,quantity,supplier,budget\nMicrofluidic chip,,1,,\nLED,,1,,\nPhotodetector,,1,,\nController board,,1,,\n",
} as const;

export async function ensureSampleFiles() {
  const directory = path.join(process.cwd(), "uploads");
  await mkdir(directory, { recursive: true });
  await Promise.all(Object.entries(sampleFiles).map(async ([name, content]) => {
    try { await writeFile(path.join(directory, name), content, { flag: "wx" }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
  }));
}
