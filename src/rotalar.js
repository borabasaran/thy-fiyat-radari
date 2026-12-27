// İlk açılıştaki rotalar. Sonraki değişiklikler sayfadan yapılır ve depoda tutulur.
const r = (varis, varis_sehir, bolge, max_aktarma = 0) =>
  ({ kalkis: 'IST', varis, kalkis_sehir: 'İstanbul', varis_sehir, bolge, max_aktarma });

export const ILK_ROTALAR = [
  r('BER', 'Berlin', 'Avrupa'), r('MUC', 'Münih', 'Avrupa'), r('FRA', 'Frankfurt', 'Avrupa'),
  r('VIE', 'Viyana', 'Avrupa'), r('AMS', 'Amsterdam', 'Avrupa'), r('FCO', 'Roma', 'Avrupa'),
  r('PVG', 'Şanghay', 'Asya'), r('HKG', 'Hong Kong', 'Asya'), r('PEK', 'Pekin', 'Asya'),
  r('CAN', 'Guangzhou', 'Asya'), r('NRT', 'Tokyo (Narita)', 'Asya'), r('HND', 'Tokyo (Haneda)', 'Asya'),
  r('KIX', 'Osaka', 'Asya'), r('ICN', 'Seul', 'Asya'), r('SGN', 'Ho Chi Minh City', 'Asya'),
  r('MIA', 'Miami', 'Amerika'), r('JFK', 'New York', 'Amerika'), r('ORD', 'Chicago', 'Amerika'),
  r('BOS', 'Boston', 'Amerika'), r('DFW', 'Dallas/Fort Worth', 'Amerika'), r('IAH', 'Houston', 'Amerika'),
  r('IAD', 'Washington, DC', 'Amerika'),
  // THY'nin aktarmasız uçmadığı (ya da Havana gibi ara duraklı uçtuğu) yerler
  r('LAS', 'Las Vegas', 'Amerika', 1), r('GIG', 'Rio de Janeiro', 'Amerika', 1),
  r('EZE', 'Buenos Aires', 'Amerika', 1), r('HAV', 'Havana', 'Amerika', 1)
];

// Yeni sürümden önce harcanan arama (GitHub'daki eski taramalar).
export const ONCEKI_HARCAMA = 40;

const bolgedekiler = (b) => ILK_ROTALAR.filter((x) => x.bolge === b).map((x) => x.kalkis + '-' + x.varis);

// Hazır gelen dönemler (MEB 2026-2027 takvimi: yarıyıl tatili 25 Ocak - 5 Şubat, Ramazan Bayramı 9-11 Mart).
// Gidiş aralığı, dönüş tatilin son hafta sonunu geçmeyecek biçimde seçildi.
export const ILK_DONEMLER = [
  { id: 'ocak-2027', ad: 'Ocak tatili', bas: '2027-01-23', bit: '2027-01-31', gece: 7, yolcu: 1, kabin: 'economy', rotalar: bolgedekiler('Asya') },
  { id: 'bayram-2027', ad: 'Ramazan Bayramı', bas: '2027-03-05', bit: '2027-03-09', gece: 5, yolcu: 1, kabin: 'economy', rotalar: bolgedekiler('Avrupa') }
];
