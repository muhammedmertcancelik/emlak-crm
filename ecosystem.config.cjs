module.exports = {
  apps: [{
    name: "payidar-crm",
    script: "server/index.js",
    cwd: __dirname,
    instances: 1,
    exec_mode: "fork",
    time: true,
    env: {
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: 3000,
      CRM_UPLOAD_DIR: "/var/lib/payidarcrm/uploads",
      CRM_BACKUP_DIR: "/var/lib/payidarcrm/backups",
    },
  }],
};
