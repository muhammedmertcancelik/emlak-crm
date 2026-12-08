"use strict";
const fs = require("node:fs");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");

const crcTable = Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++)
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});

// Photos are already compressed. Stream a standard, uncompressed ZIP so the
// entire photo collection never has to be held in server/browser memory.
async function sendPhotoZip(res, files) {
  let length = 22;
  for (const file of files) {
    file.size = (await fs.promises.stat(file.path)).size;
    file.nameBytes = Buffer.from(file.name);
    length +=
      30 + file.nameBytes.length + file.size + 16 + 46 + file.nameBytes.length;
  }
  if (files.length > 65535 || length >= 0xffffffff)
    throw Object.assign(
      new Error(
        "Fotoğraf arşivi 4 GB sınırını aşıyor. Fotoğrafları tek tek indirin.",
      ),
      { status: 413 },
    );

  async function* archive() {
    const directory = [];
    let offset = 0;
    for (const file of files) {
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(8, 6); // CRC and sizes follow the streamed contents.
      header.writeUInt16LE(33, 12); // 1980-01-01, valid DOS date.
      header.writeUInt16LE(file.nameBytes.length, 26);
      yield header;
      yield file.nameBytes;
      let crc = 0xffffffff,
        written = 0;
      for await (const chunk of fs.createReadStream(file.path)) {
        for (const byte of chunk)
          crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
        written += chunk.length;
        yield chunk;
      }
      if (written !== file.size)
        throw new Error("Fotoğraf indirme sırasında değişti.");
      crc = (crc ^ 0xffffffff) >>> 0;
      const descriptor = Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50, 0);
      descriptor.writeUInt32LE(crc, 4);
      descriptor.writeUInt32LE(file.size, 8);
      descriptor.writeUInt32LE(file.size, 12);
      yield descriptor;
      const entry = Buffer.alloc(46);
      entry.writeUInt32LE(0x02014b50, 0);
      entry.writeUInt16LE(20, 4);
      entry.writeUInt16LE(20, 6);
      entry.writeUInt16LE(8, 8);
      entry.writeUInt16LE(33, 14);
      entry.writeUInt32LE(crc, 16);
      entry.writeUInt32LE(file.size, 20);
      entry.writeUInt32LE(file.size, 24);
      entry.writeUInt16LE(file.nameBytes.length, 28);
      entry.writeUInt32LE(offset, 42);
      directory.push(entry, file.nameBytes);
      offset +=
        header.length + file.nameBytes.length + file.size + descriptor.length;
    }
    const centralSize = directory.reduce((sum, part) => sum + part.length, 0);
    yield* directory;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(offset, 16);
    yield end;
  }
  res.writeHead(200, {
    "Content-Type": "application/zip",
    "Content-Disposition": 'attachment; filename="portfoy-fotograflari.zip"',
    "Content-Length": length,
    "Cache-Control": "no-store",
  });
  try {
    await pipeline(Readable.from(archive()), res);
  } catch (error) {
    if (!res.destroyed) res.destroy(error);
  }
}
module.exports = { sendPhotoZip };
