# Payidar CRM — Canlıya Geçiş Yapılacaklar

Bu liste, uygulamayı yerel/ofis içi kullanımdan güvenli bir canlı ortama geçirmek için hazırlanmıştır.

## Mevcut durum

- [x] Portföy, müşteri, ajanda, eşleştirme, mesajlaşma ve satış akışları çalışıyor.
- [x] Rol ve şirket erişimleri uygulanıyor.
- [x] Fotoğraf kolajı, tekli indirme ve toplu ZIP indirme çalışıyor.
- [x] Mahallelerde çoklu seçim ve noktalı fiyat girişi çalışıyor.
- [x] Ortak ağ özelliği kapatıldı.
- [x] Kullanım rehberi kaldırıldı.
- [x] Test paketi ve arayüz testleri geçti.
- [x] Üretim ortamı değişkenleri için `.env.example` hazırlandı.
- [x] PM2 başlangıç yapılandırması hazırlandı.
- [x] Yerel/veri dosyası ve fotoğraf yedekleme komutu hazırlandı.
- [x] Üretimde eksik ayarlarla başlama ve yanlış dış dinleme engellendi.
- [x] Kontrollü SIGTERM/SIGINT kapanışı eklendi.
- [x] PostgreSQL arka ucu ve boş veritabanına aktarım eklendi.
- [x] PostgreSQL ile fotoğraflı yedek ve geri yükleme yerelde denendi.
- [x] Linux servisleri, günlük yedekleme zamanlayıcısı ve HTTPS vekil şablonu hazırlandı.
- [x] Kaynak kod paketleme komutu eklendi. Veri, yüklemeler ve ortam sırları ayrı taşınır.
- [ ] İnternete açık canlı sunucu kurulmadı.
- [ ] HTTPS ve alan adı kurulmadı.
- [ ] Üretim veritabanına geçilmedi.

## 1. Sunucu ve alan adı

- [ ] Canlı sunucu veya güvenilir bulut sağlayıcı seç.
- [ ] Alan adı belirle ve DNS kayıtlarını sunucuya yönlendir.
- [ ] Sunucuda Node.js 22 veya üzerini kur.
- [ ] Uygulamayı ayrı bir sistem kullanıcısıyla çalıştır.
- [ ] Uygulama için `NODE_ENV=production` ayarla.
- [ ] Sabit, rastgele ve en az 32 karakterlik `JWT_SECRET` oluştur.
- [ ] `HOST=127.0.0.1` kullan; uygulamayı doğrudan internete açma.
- [ ] Nginx, Caddy veya benzeri ters vekil kur.
- [ ] Alan adı için geçerli TLS sertifikası kur ve otomatik yenilemeyi etkinleştir.
- [ ] HTTP isteklerini HTTPS’ye yönlendir.
- [ ] Yalnızca 80 ve 443 portlarını dışarı aç.
- [ ] SSH erişimini anahtar, sınırlı kullanıcı ve mümkünse IP kısıtlamasıyla koru.

## 2. Veritabanı ve dosyalar

- [ ] Hazırlanan PostgreSQL arka ucunu canlı sunucuda devreye al.
- [ ] Veritabanı bağlantı bilgilerini kaynak koda koyma; ortam değişkeni kullan.
- [ ] Mevcut `data/database.json` verisini kontrollü biçimde aktar.
- [ ] Aktarım sonrası şirket, kullanıcı, portföy, müşteri, görev ve satış sayılarını karşılaştır.
- [ ] `data/uploads` içindeki fotoğraf, video ve belgeleri güvenli depolamaya taşı.
- [ ] Yüklenen dosyalar için boyut, tür ve erişim kontrollerini koru.
- [ ] Veritabanı ve dosya yedeklerini ayrı konumlarda sakla.
- [ ] Günlük otomatik yedekleme ve belirli süreli yedek saklama politikası oluştur.
- [ ] En az bir yedekten geri yükleme provası yap.

## 3. Güvenlik

- [ ] Üretim parolalarını ve örnek hesapları değiştir.
- [ ] Yönetici hesaplarında güçlü parola ve mümkünse MFA kullan.
- [ ] Çerezlerin `Secure`, `HttpOnly` ve `SameSite` ayarlarını HTTPS altında doğrula.
- [ ] CORS ve kaynak kontrolünü yalnızca gerçek alan adıyla sınırla.
- [ ] Sunucu, veritabanı ve dosya depolama erişimlerini en az yetkiyle yapılandır.
- [ ] Hata yanıtlarında dosya yolları, sırlar ve iç sistem bilgileri görünmediğini kontrol et.
- [ ] Giriş, parola değiştirme, dosya yükleme ve yedek uç noktalarını sınırlandır.
- [ ] Bağımsız güvenlik taraması veya kısa bir penetrasyon testi yaptır.
- [ ] Kişisel verilerin saklama, silme, erişim ve yedekleme kurallarını yazılı hale getir.

## 4. İzleme ve işletim

- [ ] Uygulamayı PM2, systemd veya Windows hizmetiyle otomatik başlat.
- [ ] Hata loglarını merkezi ve dönen log dosyalarıyla sakla.
- [ ] `/api/health` için izleme ve uyarı ekle.
- [ ] Disk, RAM, CPU, veritabanı ve yüklenen dosya alanı kullanımını izle.
- [ ] Yedekleme başarısızlıkları için uyarı oluştur.
- [ ] Uygulama çökerse otomatik yeniden başlatma ve bakım prosedürü belirle.
- [ ] Kullanıcıların destek talebi ileteceği iletişim kanalını belirle.

## 5. Canlı öncesi kabul testi

- [ ] Yeni şirket ve kullanıcı oluşturma.
- [ ] Yönetici, danışman, sekreter ve koordinasyon yetkilerini kontrol etme.
- [ ] Portföy ve müşteri ekleme, düzenleme ve silme.
- [ ] Noktalı fiyat, mahalle çoklu seçimi ve hak sahibi ataması.
- [ ] Fotoğraf görüntüleme, tekli indirme ve ZIP indirme.
- [ ] Müşterilerin Genel Koordinasyon panelinde görünmesi.
- [ ] Kişisel yapılacak iş ekleme ve tamamlanan işin listede kalması.
- [ ] Eşleştirme puanının toplam uyuma doğru yansıması.
- [ ] Satış bitirme ve komisyon dağıtım hesaplarının doğrulanması.
- [ ] Yedekten geri yükleme ve veri sayılarının karşılaştırılması.
- [ ] Mobil cihazdan HTTPS ile giriş ve temel işlemler.
- [ ] Farklı kullanıcıların birbirine ait gizli kayıtları görememesi.

## 6. Yayına alma sırası

Kurulum komutları ve geri dönüş adımları [sunucu kurulum dosyasında](deploy/README.md) bulunuyor.

1. Sunucu, alan adı ve HTTPS’yi hazırla.
2. Üretim veritabanını kur ve veriyi aktar.
3. Dosyaları ve yedekleme sistemini kur.
4. Ortam değişkenlerini ve hizmet otomatik başlatmayı ayarla.
5. Kabul testlerinin tamamını çalıştır.
6. Önce birkaç kullanıcıyla sınırlı pilot yayın yap.
7. Pilot sorunlarını düzelt ve son yedek al.
8. Tüm ekibe aç.

## Canlıya geçiş kararı

Canlıya geçiş için 1, 2 ve 3. bölümlerdeki zorunlu maddeler tamamlanmalı; 5. bölümdeki kabul testleri başarısız olmamalıdır. Bu dosyadaki tüm kutular işaretlenmeden uygulama genel internete açılmamalıdır.
