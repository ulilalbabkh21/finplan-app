import sqlite3,pathlib
db=sqlite3.connect(':memory:')
db.executescript("""PRAGMA foreign_keys=ON;
CREATE TABLE m_user(id TEXT PRIMARY KEY,status TEXT DEFAULT 'ACTIVE',email_verified_on TEXT);
CREATE TABLE m_category(id TEXT PRIMARY KEY,user_id TEXT REFERENCES m_user(id),name TEXT,kind TEXT,parent_id TEXT,sort_order INT,created_by TEXT,changed_by TEXT,UNIQUE(user_id,id),FOREIGN KEY(user_id,parent_id) REFERENCES m_category(user_id,id));
CREATE TABLE m_account(id TEXT PRIMARY KEY,user_id TEXT REFERENCES m_user(id),name TEXT,kind TEXT,opening_balance INT,active INT,portfolio_type TEXT,portfolio_category_id TEXT,created_by TEXT,changed_by TEXT,account_number TEXT);
CREATE TABLE s_auth_token(id TEXT PRIMARY KEY,user_id TEXT REFERENCES m_user(id),kind TEXT);
INSERT INTO m_user(id) VALUES('existing');
INSERT INTO m_category VALUES('old','existing','Original','EXPENSE',NULL,1,'existing','existing');
""")
sql=(pathlib.Path(__file__).parent/'../migrations/20270101_default_master.sql').read_text()
db.executescript(sql)
db.execute("UPDATE m_user SET email_verified_on='now' WHERE id='existing'")
db.execute("INSERT INTO s_auth_token VALUES('old','existing','SESSION')")
assert db.execute("SELECT COUNT(*) FROM m_category WHERE user_id='existing'").fetchone()[0]==1
def register(uid):db.execute("INSERT INTO m_user(id) VALUES(?)",(uid,))
def activate(uid):db.execute("UPDATE m_user SET email_verified_on='now' WHERE id=?",(uid,))
register('a')
assert db.execute("SELECT COUNT(*) FROM m_category WHERE user_id='a'").fetchone()[0]==0
activate('a')
assert db.execute("SELECT COUNT(*) FROM m_category WHERE user_id='a'").fetchone()[0]==94
assert db.execute("SELECT COUNT(*) FROM m_account WHERE user_id='a' AND opening_balance=0 AND account_number IS NULL AND kind IN ('SAVING','INVESTMENT')").fetchone()[0]==16
assert db.execute("SELECT COUNT(*) FROM m_master_reference WHERE user_id='a'").fetchone()[0]==29
db.execute("UPDATE m_category SET name='Personal' WHERE user_id='a' AND name='Gaji'")
db.execute("UPDATE s_default_master SET name='Gaji baru' WHERE name='Gaji'")
register('b');activate('b')
assert db.execute("SELECT COUNT(*) FROM m_category WHERE user_id='b' AND name='Gaji baru'").fetchone()[0]==1
assert db.execute("SELECT COUNT(*) FROM m_category WHERE user_id='a' AND name='Personal'").fetchone()[0]==1
db.execute("INSERT INTO s_auth_token VALUES('aa','a','SESSION')")
assert db.execute("SELECT COUNT(*) FROM m_category WHERE user_id='a'").fetchone()[0]==94
register('c');db.execute("INSERT INTO s_auth_token VALUES('cc','c','SESSION')")
assert db.execute("SELECT COUNT(*) FROM m_account WHERE user_id='c'").fetchone()[0]==16
db.executescript(sql)
assert db.execute("SELECT COUNT(*) FROM s_default_master").fetchone()[0]==139
assert db.execute("SELECT COUNT(*) FROM s_default_master WHERE name='Gaji baru'").fetchone()[0]==1
assert db.execute("SELECT COUNT(*) FROM m_account a LEFT JOIN m_category c ON c.user_id=a.user_id AND c.id=a.portfolio_category_id WHERE c.id IS NULL").fetchone()[0]==0
print('PASS: 139 defaults, existing user unchanged, activation, first login, isolated copies, zero portfolios, repeat migration and login')
