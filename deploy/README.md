# Payidar CRM sunucu kurulumu

## GitHub Actions ile güncelleme

GitHub deposunda **Actions → CRM - Canliya Yayinla → Run workflow → main** seçilir.
Kod önce GitHub'a gönderilmelidir; bilgisayardaki kaydedilmemiş veya gönderilmemiş değişiklikler yayımlanmaz.
Her push otomatik yayın başlatmaz. Yalnızca `main` dalındaki elle başlatılan çalıştırmalar yayın yapar.

Akış uygulama, PostgreSQL ve yayın/geri dönüş testlerini çalıştırır; üretim bağımlılıklarını güvenlik taramasından geçirir.
Sunucuda mevcut verilerin yedeği alınır, kod `/opt/payidarcrm-releases/` altında ayrı bir sürüme kurulur.
`/opt/payidarcrm-current` bağlantısı yeni sürüme geçirilip servis başlatılır. Sağlık kontrolü başarısızsa önceki koda otomatik dönülür.
Yayın sırasında kısa bir kesinti olabilir. Veritabanı, fotoğraflar ve `/etc/payidarcrm.env` değiştirilmez.
Şema/veri dönüşümü gerektiren güncellemeler ayrıca uyumlu bir geçiş ve geri dönüş planıyla yapılmalıdır; kod geri dönüşü veri dönüşümünü geri almaz.

Gerekli Actions repository secrets:

| Secret | İçerik |
| --- | --- |
| `PAYIDAR_DEPLOY_HOST` | VPS IPv4 adresi |
| `PAYIDAR_DEPLOY_KEY` | Yalnızca yayın işlemi için oluşturulan özel SSH anahtarı |
| `PAYIDAR_SSH_KNOWN_HOSTS` | Doğrulanmış sunucu SSH host anahtarı satırı |

Özel anahtar kaynak koduna konmaz. Sunucudaki karşılığı `restrict,command="/usr/local/sbin/payidarcrm-github-deploy"`
seçenekleriyle kısıtlıdır; etkileşimli kabuk veya port yönlendirme açamaz. Alıcı script root sahibindedir ve
yayın paketiyle otomatik güncellenmez. Script değişirse yönetici SSH bağlantısıyla ayrıca güncellenmelidir.
Sunucuda `payidarbuild` kullanıcısı, `/var/cache/payidarcrm-build` dizini ve uygulama/yedek servislerinin
`WorkingDirectory=/opt/payidarcrm-current` drop-in ayarı bir kere hazırlanır.

`data/database.json`, yüklemeler ve yedekler Git takibine ve yayın paketine dahil edilmez.
Önceden commit edilmiş dosyaları takipten çıkarmak eski Git geçmişini silmez.

## İlk sunucu kurulumu

Yerel üretim provası PostgreSQL ile tamamlandı. Canlı kurulum için Linux sunucu, kurulumu yapabilecek SSH hesabı ve sunucuya yönlendirilmiş bir alan adı gerekir.

1. Yerelde `npm run release` ile kaynak paketini oluştur. Geçiş sırasında kayıt girişini durdur ve `npm run backup` ile veri ve medya yedeğini al. Paketi ve yedeği SSH üzerinden ayrı ayrı aktar.
2. Sunucuda Node.js, PostgreSQL ve Caddy'yi kur. `payidarcrm` sistem kullanıcısını, boş PostgreSQL veritabanını ve yalnızca o veritabanına erişen uygulama rolünü oluştur. Paketi `/opt/payidarcrm` altında aç ve `npm ci --omit=dev` çalıştır. Node yolu farklıysa servis dosyalarındaki `ExecStart` değerlerini güncelle.
3. `.env.example` dosyasını temel alarak `/etc/payidarcrm.env` dosyasını oluştur. PostgreSQL bağlantısını ve rastgele `JWT_SECRET` değerini gir. Ortam dosyasını yalnızca sistem yöneticisinin okuyabildiği izinlerle sakla. Geçiş yedeğinin ayrı bir kopyasını doğrula.
4. `/var/lib/payidarcrm` dizinini aç ve sahipliğini `payidarcrm` kullanıcısına ver. Ortam değişkenlerini güvenli biçimde yükleyip uygulama kullanıcısıyla `npm run restore:postgres -- /gecis/yedek-klasoru` komutunu çalıştır. Hedef veritabanı boş ve `CRM_UPLOAD_DIR` henüz oluşturulmamış olmalı. Aktarım verilerin tamamını PostgreSQL'e yazarken karşılaştırır ve medya dosyalarının boyutlarını doğrular. Bir dosya kopyası yarım kalırsa sonraki denemede boş bir hedef dizin kullan.
5. `deploy` içindeki üç servis ve zamanlayıcı dosyasını `/etc/systemd/system/` dizinine yerleştir. `systemctl daemon-reload` ve `systemctl enable --now payidarcrm.service payidarcrm-backup.timer` komutlarını çalıştır. `Caddyfile.example` içindeki örnek alan adını değiştirip Caddy yapılandırmasına uygula. Caddy doğrudan internete bakacak şekilde hazırlanmıştır ve Node tarafında istemci IP'si ile istek sınırı uygulanır.
6. Alan adından HTTPS, giriş, panel yetkileri, fotoğraf yükleme ve ZIP indirme akışını dene. `systemctl start payidarcrm-backup.service` ile ilk sunucu yedeğini al ve ayrı depolamaya kopyalandığını doğrula. Dışarıdan `/api/health` izleme ve yedekleme hatası uyarısını sunucuda ayarla. Küçük kullanıcı grubuyla pilot testten sonra erişimi genişlet.

Günlük zamanlayıcı İstanbul saatiyle 03.00'te yedek alır. Ayrı depolama ve saklama süresi gerçek sunucuda yapılandırılır. Geri dönüş gerekirse yayını durdur, son çalışır yedeği ayrı bir boş veritabanına ve yeni dosya dizinine yükle, ayarları o hedefe yönlendirip servis başlatmadan önce veri kaybı aralığını kontrol et.

PostgreSQL arka ucu, mevcut kayıt biçimini tek JSONB belge olarak saklar ve eşzamanlı yazmaları sıraya alır. Bu yapı mevcut iş kurallarını ve kimlikleri korur. Büyük veri ve yüksek işlem hacmi için tablo bazlı ayrıştırma, performans testi ve dağıtık istek sınırı ayrı bir geçiştir.

Yerel tekrar testi için iki boş test veritabanını `CRM_TEST_DATABASE_URL` ve `CRM_TEST_RESTORE_URL` değişkenlerine verip `npm run test:postgres` çalıştır.
