"use strict";
const fs = require("node:fs");
const path = require("node:path");

function readSnapshot(file) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const required = ["companies", "users", "companyMemberships", "properties", "customers", "followUps"];
  if (!data || required.some((key) => !Array.isArray(data[key]))) {
    throw new Error("Tam CRM veritabanı yedeği gerekli.");
  }
  return data;
}

function validateFiles(data, directory) {
  const media = new Map((data.media || []).map((entry) => [entry.id, entry]));
  for (const property of data.properties) {
    for (const entry of [...(property.images || []), ...(property.videos || []), ...(property.documents || [])]) {
      const prefix = "/api/media/";
      if (entry.startsWith(prefix) && media.get(entry.slice(prefix.length))?.companyId !== property.companyId) {
        throw new Error("Portföyde eksik veya geçersiz dosya bağlantısı var.");
      }
    }
  }
  for (const [id, entry] of media) {
    if (typeof id !== "string" || !/^[a-f0-9-]+\.(jpg|png|webp|pdf|mp4)$/i.test(id)) {
      throw new Error("Geçersiz dosya kimliği.");
    }
    const stat = fs.lstatSync(path.join(directory, id), { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size !== entry.size) {
      throw new Error("Kayıtlı dosya eksik veya dosya boyutu uyuşmuyor: " + id);
    }
  }
  return [...media.keys()];
}

function copyFiles(ids, source, destination) {
  fs.mkdirSync(destination, { mode: 0o700 });
  for (const id of ids) {
    const file = path.join(destination, id);
    fs.copyFileSync(path.join(source, id), file, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(file, 0o600);
  }
}

module.exports = { readSnapshot, validateFiles, copyFiles };
