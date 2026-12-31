CREATE TABLE IF NOT EXISTS s_default_master (
 id TEXT PRIMARY KEY NOT NULL, group_code TEXT NOT NULL CHECK(group_code IN ('CATEGORY','PORTFOLIO','BANK','PAYMENT')),
 name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 kind TEXT, parent_id TEXT REFERENCES s_default_master(id), portfolio_type TEXT,
 sort_order INTEGER NOT NULL CHECK(sort_order BETWEEN 1 AND 999999),
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 CHECK((group_code='CATEGORY' AND kind IN ('INCOME','EXPENSE','SAVING','INVESTMENT') AND portfolio_type IS NULL) OR (group_code='CATEGORY' AND kind='OBLIGATION' AND portfolio_type IS NULL) OR (group_code='PORTFOLIO' AND kind IN ('SAVING','INVESTMENT') AND parent_id IS NOT NULL AND portfolio_type IS NOT NULL) OR (group_code IN ('BANK','PAYMENT') AND kind IS NULL AND parent_id IS NULL AND portfolio_type IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_default_master_name ON s_default_master(group_code,COALESCE(kind,''),COALESCE(parent_id,''),lower(trim(name)));
CREATE TABLE IF NOT EXISTS s_user_master_init(user_id TEXT PRIMARY KEY REFERENCES m_user(id),initialized_on TEXT);
CREATE TABLE IF NOT EXISTS m_master_reference(
 id TEXT PRIMARY KEY NOT NULL,user_id TEXT NOT NULL REFERENCES m_user(id),group_code TEXT NOT NULL CHECK(group_code IN ('BANK','PAYMENT')),
 name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),sort_order INTEGER NOT NULL CHECK(sort_order BETWEEN 1 AND 999999),active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_master_reference ON m_master_reference(user_id,group_code,lower(trim(name)));
CREATE TABLE IF NOT EXISTS s_default_master_seed(version INTEGER PRIMARY KEY);
INSERT OR IGNORE INTO s_default_master(id,group_code,name,kind,parent_id,portfolio_type,sort_order,active) SELECT * FROM (VALUES
('d001','CATEGORY','Pendapatan utama','INCOME',NULL,NULL,1,1),
('d002','CATEGORY','Gaji','INCOME','d001',NULL,2,1),
('d003','CATEGORY','Bonus','INCOME','d001',NULL,3,1),
('d004','CATEGORY','THR','INCOME','d001',NULL,4,1),
('d005','CATEGORY','Tunjangan','INCOME','d001',NULL,5,1),
('d006','CATEGORY','Lembur','INCOME','d001',NULL,6,1),
('d007','CATEGORY','Pendapatan tambahan','INCOME',NULL,NULL,7,1),
('d008','CATEGORY','Usaha sampingan','INCOME','d007',NULL,8,1),
('d009','CATEGORY','Freelance','INCOME','d007',NULL,9,1),
('d010','CATEGORY','Komisi','INCOME','d007',NULL,10,1),
('d011','CATEGORY','Sewa','INCOME','d007',NULL,11,1),
('d012','CATEGORY','Hadiah','INCOME','d007',NULL,12,1),
('d013','CATEGORY','Lainnya','INCOME','d007',NULL,13,1),
('d014','CATEGORY','Kebutuhan keluarga','EXPENSE',NULL,NULL,14,1),
('d015','CATEGORY','Suami','EXPENSE','d014',NULL,15,1),
('d016','CATEGORY','Istri','EXPENSE','d014',NULL,16,1),
('d017','CATEGORY','Anak','EXPENSE','d014',NULL,17,1),
('d018','CATEGORY','Orang tua','EXPENSE','d014',NULL,18,1),
('d019','CATEGORY','Kebutuhan lainnya','EXPENSE','d014',NULL,19,1),
('d020','CATEGORY','Rumah tangga','EXPENSE',NULL,NULL,20,1),
('d021','CATEGORY','Belanja dapur','EXPENSE','d020',NULL,21,1),
('d022','CATEGORY','Listrik','EXPENSE','d020',NULL,22,1),
('d023','CATEGORY','Air','EXPENSE','d020',NULL,23,1),
('d024','CATEGORY','Gas','EXPENSE','d020',NULL,24,1),
('d025','CATEGORY','Internet','EXPENSE','d020',NULL,25,1),
('d026','CATEGORY','Perawatan rumah','EXPENSE','d020',NULL,26,1),
('d027','CATEGORY','Perlengkapan rumah','EXPENSE','d020',NULL,27,1),
('d028','CATEGORY','Transportasi','EXPENSE',NULL,NULL,28,1),
('d029','CATEGORY','Ojek online','EXPENSE','d028',NULL,29,1),
('d030','CATEGORY','BBM','EXPENSE','d028',NULL,30,1),
('d031','CATEGORY','Parkir','EXPENSE','d028',NULL,31,1),
('d032','CATEGORY','Tol','EXPENSE','d028',NULL,32,1),
('d033','CATEGORY','Transportasi umum','EXPENSE','d028',NULL,33,1),
('d034','CATEGORY','Servis kendaraan','EXPENSE','d028',NULL,34,1),
('d035','CATEGORY','Makanan & minuman','EXPENSE',NULL,NULL,35,1),
('d036','CATEGORY','Makan harian','EXPENSE','d035',NULL,36,1),
('d037','CATEGORY','Makan di luar','EXPENSE','d035',NULL,37,1),
('d038','CATEGORY','Kopi & camilan','EXPENSE','d035',NULL,38,1),
('d039','CATEGORY','Kesehatan','EXPENSE',NULL,NULL,39,1),
('d040','CATEGORY','Obat','EXPENSE','d039',NULL,40,1),
('d041','CATEGORY','Dokter','EXPENSE','d039',NULL,41,1),
('d042','CATEGORY','Asuransi kesehatan','EXPENSE','d039',NULL,42,1),
('d043','CATEGORY','Perawatan kesehatan','EXPENSE','d039',NULL,43,1),
('d044','CATEGORY','Pendidikan','EXPENSE',NULL,NULL,44,1),
('d045','CATEGORY','Sekolah','EXPENSE','d044',NULL,45,1),
('d046','CATEGORY','Kursus','EXPENSE','d044',NULL,46,1),
('d047','CATEGORY','Buku & alat tulis','EXPENSE','d044',NULL,47,1),
('d048','CATEGORY','Belanja pribadi','EXPENSE',NULL,NULL,48,1),
('d049','CATEGORY','Shopping','EXPENSE','d048',NULL,49,1),
('d050','CATEGORY','Pakaian','EXPENSE','d048',NULL,50,1),
('d051','CATEGORY','Perawatan diri','EXPENSE','d048',NULL,51,1),
('d052','CATEGORY','Komunikasi','EXPENSE',NULL,NULL,52,1),
('d053','CATEGORY','Pulsa','EXPENSE','d052',NULL,53,1),
('d054','CATEGORY','Paket data','EXPENSE','d052',NULL,54,1),
('d055','CATEGORY','Hiburan & liburan','EXPENSE',NULL,NULL,55,1),
('d056','CATEGORY','Hiburan','EXPENSE','d055',NULL,56,1),
('d057','CATEGORY','Liburan','EXPENSE','d055',NULL,57,1),
('d058','CATEGORY','Tiket perjalanan','EXPENSE','d055',NULL,58,1),
('d059','CATEGORY','Sosial & ibadah','EXPENSE',NULL,NULL,59,1),
('d060','CATEGORY','Zakat','EXPENSE','d059',NULL,60,1),
('d061','CATEGORY','Sedekah','EXPENSE','d059',NULL,61,1),
('d062','CATEGORY','Donasi','EXPENSE','d059',NULL,62,1),
('d063','CATEGORY','Hadiah','EXPENSE','d059',NULL,63,1),
('d064','CATEGORY','Iuran lingkungan','EXPENSE','d059',NULL,64,1),
('d065','CATEGORY','Pengeluaran lain','EXPENSE',NULL,NULL,65,1),
('d066','CATEGORY','Biaya administrasi','EXPENSE','d065',NULL,66,1),
('d067','CATEGORY','Pajak','EXPENSE','d065',NULL,67,1),
('d068','CATEGORY','Tak terduga','EXPENSE','d065',NULL,68,1),
('d069','CATEGORY','Lainnya','EXPENSE','d065',NULL,69,1),
('d070','CATEGORY','Kewajiban','OBLIGATION',NULL,NULL,70,1),
('d071','CATEGORY','KPR','OBLIGATION','d070',NULL,71,1),
('d072','CATEGORY','Kartu Kredit','OBLIGATION','d070',NULL,72,1),
('d073','CATEGORY','Pinjaman','OBLIGATION','d070',NULL,73,1),
('d074','CATEGORY','Cicilan kendaraan','OBLIGATION','d070',NULL,74,1),
('d075','CATEGORY','Cicilan lainnya','OBLIGATION','d070',NULL,75,1),
('d076','CATEGORY','Paylater','OBLIGATION','d070',NULL,76,1),
('d077','CATEGORY','Tabungan','SAVING',NULL,NULL,77,1),
('d078','CATEGORY','Dana darurat','SAVING','d077',NULL,78,1),
('d079','CATEGORY','Pendidikan','SAVING','d077',NULL,79,1),
('d080','CATEGORY','Liburan','SAVING','d077',NULL,80,1),
('d081','CATEGORY','Rumah','SAVING','d077',NULL,81,1),
('d082','CATEGORY','Kendaraan','SAVING','d077',NULL,82,1),
('d083','CATEGORY','Pernikahan','SAVING','d077',NULL,83,1),
('d084','CATEGORY','Haji & Umrah','SAVING','d077',NULL,84,1),
('d085','CATEGORY','Tabungan umum','SAVING','d077',NULL,85,1),
('d086','CATEGORY','Investasi','INVESTMENT',NULL,NULL,86,1),
('d087','CATEGORY','Emas','INVESTMENT','d086',NULL,87,1),
('d088','CATEGORY','Reksa Dana','INVESTMENT','d086',NULL,88,1),
('d089','CATEGORY','Saham','INVESTMENT','d086',NULL,89,1),
('d090','CATEGORY','Deposito','INVESTMENT','d086',NULL,90,1),
('d091','CATEGORY','Obligasi','INVESTMENT','d086',NULL,91,1),
('d092','CATEGORY','Dana pensiun','INVESTMENT','d086',NULL,92,1),
('d093','CATEGORY','Properti','INVESTMENT','d086',NULL,93,1),
('d094','CATEGORY','Investasi lainnya','INVESTMENT','d086',NULL,94,1),
('d095','PORTFOLIO','Dana darurat','SAVING','d078','TABUNGAN',95,1),
('d096','PORTFOLIO','Pendidikan','SAVING','d079','TABUNGAN',96,1),
('d097','PORTFOLIO','Liburan','SAVING','d080','TABUNGAN',97,1),
('d098','PORTFOLIO','Rumah','SAVING','d081','TABUNGAN',98,1),
('d099','PORTFOLIO','Kendaraan','SAVING','d082','TABUNGAN',99,1),
('d100','PORTFOLIO','Pernikahan','SAVING','d083','TABUNGAN',100,1),
('d101','PORTFOLIO','Haji & Umrah','SAVING','d084','TABUNGAN',101,1),
('d102','PORTFOLIO','Tabungan umum','SAVING','d085','TABUNGAN',102,1),
('d103','PORTFOLIO','Emas','INVESTMENT','d087','LAINNYA',103,1),
('d104','PORTFOLIO','Reksa Dana','INVESTMENT','d088','LAINNYA',104,1),
('d105','PORTFOLIO','Saham','INVESTMENT','d089','LAINNYA',105,1),
('d106','PORTFOLIO','Deposito','INVESTMENT','d090','LAINNYA',106,1),
('d107','PORTFOLIO','Obligasi','INVESTMENT','d091','LAINNYA',107,1),
('d108','PORTFOLIO','Dana pensiun','INVESTMENT','d092','LAINNYA',108,1),
('d109','PORTFOLIO','Properti','INVESTMENT','d093','LAINNYA',109,1),
('d110','PORTFOLIO','Investasi lainnya','INVESTMENT','d094','LAINNYA',110,1),
('d111','BANK','BNI',NULL,NULL,NULL,111,1),
('d112','BANK','BCA',NULL,NULL,NULL,112,1),
('d113','BANK','BRI',NULL,NULL,NULL,113,1),
('d114','BANK','Mandiri',NULL,NULL,NULL,114,1),
('d115','BANK','CIMB Niaga',NULL,NULL,NULL,115,1),
('d116','BANK','BTN',NULL,NULL,NULL,116,1),
('d117','BANK','BSI',NULL,NULL,NULL,117,1),
('d118','BANK','Bank Jago',NULL,NULL,NULL,118,1),
('d119','BANK','SeaBank',NULL,NULL,NULL,119,1),
('d120','BANK','Jenius',NULL,NULL,NULL,120,1),
('d121','BANK','Bank MAS',NULL,NULL,NULL,121,1),
('d122','BANK','blu by BCA Digital',NULL,NULL,NULL,122,1),
('d123','BANK','Bank Neo Commerce',NULL,NULL,NULL,123,1),
('d124','BANK','Bank Permata',NULL,NULL,NULL,124,1),
('d125','BANK','Danamon',NULL,NULL,NULL,125,1),
('d126','BANK','Maybank',NULL,NULL,NULL,126,1),
('d127','BANK','OCBC',NULL,NULL,NULL,127,1),
('d128','BANK','Bank Mega',NULL,NULL,NULL,128,1),
('d129','BANK','Bank Syariah',NULL,NULL,NULL,129,1),
('d130','BANK','Bank lainnya',NULL,NULL,NULL,130,1),
('d131','PAYMENT','Tunai',NULL,NULL,NULL,131,1),
('d132','PAYMENT','Transfer bank',NULL,NULL,NULL,132,1),
('d133','PAYMENT','QRIS',NULL,NULL,NULL,133,1),
('d134','PAYMENT','Kartu debit',NULL,NULL,NULL,134,1),
('d135','PAYMENT','Kartu kredit',NULL,NULL,NULL,135,1),
('d136','PAYMENT','Dompet digital',NULL,NULL,NULL,136,1),
('d137','PAYMENT','Virtual account',NULL,NULL,NULL,137,1),
('d138','PAYMENT','Autodebet',NULL,NULL,NULL,138,1),
('d139','PAYMENT','Metode lainnya',NULL,NULL,NULL,139,1)) WHERE NOT EXISTS(SELECT 1 FROM s_default_master_seed WHERE version=1);
INSERT OR IGNORE INTO s_default_master_seed VALUES(1);
CREATE TRIGGER IF NOT EXISTS default_master_queue AFTER INSERT ON m_user
BEGIN INSERT INTO s_user_master_init(user_id) VALUES(NEW.id); END;
CREATE TRIGGER IF NOT EXISTS default_master_activate AFTER UPDATE OF email_verified_on ON m_user
WHEN OLD.email_verified_on IS NULL AND NEW.email_verified_on IS NOT NULL AND NEW.status='ACTIVE'
BEGIN UPDATE s_user_master_init SET initialized_on=CURRENT_TIMESTAMP WHERE user_id=NEW.id AND initialized_on IS NULL; END;
CREATE TRIGGER IF NOT EXISTS default_master_first_session AFTER INSERT ON s_auth_token
WHEN NEW.kind='SESSION'
BEGIN UPDATE s_user_master_init SET initialized_on=CURRENT_TIMESTAMP WHERE user_id=NEW.user_id AND initialized_on IS NULL; END;
CREATE TRIGGER IF NOT EXISTS default_master_copy AFTER UPDATE OF initialized_on ON s_user_master_init
WHEN OLD.initialized_on IS NULL AND NEW.initialized_on IS NOT NULL
BEGIN
 INSERT INTO m_category(id,user_id,name,kind,parent_id,sort_order,created_by,changed_by)
 SELECT NEW.user_id||':dm:'||d.id,NEW.user_id,d.name,d.kind,NULL,d.sort_order,NEW.user_id,NEW.user_id FROM s_default_master d
 WHERE d.group_code='CATEGORY' AND d.parent_id IS NULL AND d.active=1;
 INSERT INTO m_category(id,user_id,name,kind,parent_id,sort_order,created_by,changed_by)
 SELECT NEW.user_id||':dm:'||d.id,NEW.user_id,d.name,d.kind,NEW.user_id||':dm:'||d.parent_id,d.sort_order,NEW.user_id,NEW.user_id FROM s_default_master d JOIN m_category p ON p.user_id=NEW.user_id AND p.id=NEW.user_id||':dm:'||d.parent_id AND p.kind=d.kind
 WHERE d.group_code='CATEGORY' AND d.active=1;
 INSERT INTO m_account(id,user_id,name,kind,opening_balance,active,portfolio_type,portfolio_category_id,created_by,changed_by)
 SELECT NEW.user_id||':dm:'||d.id,NEW.user_id,d.name,d.kind,0,1,d.portfolio_type,c.id,NEW.user_id,NEW.user_id FROM s_default_master d JOIN m_category c ON c.user_id=NEW.user_id AND c.id=NEW.user_id||':dm:'||d.parent_id AND c.kind=d.kind
 WHERE d.group_code='PORTFOLIO' AND d.active=1 AND NOT EXISTS(SELECT 1 FROM m_category z WHERE z.user_id=NEW.user_id AND z.parent_id=c.id);
 INSERT INTO m_master_reference(id,user_id,group_code,name,sort_order,active)
 SELECT NEW.user_id||':dm:'||d.id,NEW.user_id,d.group_code,d.name,d.sort_order,1 FROM s_default_master d WHERE d.group_code IN ('BANK','PAYMENT') AND d.active=1;
END;
