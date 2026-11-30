ALTER TABLE m_user_setting ADD COLUMN preferences_json TEXT NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS s_system_setting (
 id INTEGER PRIMARY KEY CHECK(id=1),
 maintenance_enabled INTEGER NOT NULL DEFAULT 0 CHECK(maintenance_enabled IN (0,1)),
 maintenance_message TEXT NOT NULL DEFAULT 'FinPlan sedang berbenah agar pengalaman mengatur keuanganmu semakin baik.',
 created_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, created_by TEXT NOT NULL,
 changed_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, changed_by TEXT NOT NULL
);
INSERT OR IGNORE INTO s_system_setting(id,created_by,changed_by) VALUES(1,'SYSTEM','SYSTEM');
CREATE TABLE IF NOT EXISTS s_settings_audit (
 id TEXT PRIMARY KEY NOT NULL, actor_id TEXT NOT NULL REFERENCES m_user(id),
 event TEXT NOT NULL CHECK(event IN ('MAINTENANCE_ON','MAINTENANCE_OFF','USER_ACTIVATED','USER_DEACTIVATED','RESET_TRANSACTIONS')),
 target_id TEXT, detail TEXT NOT NULL DEFAULT '',
 created_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, created_by TEXT NOT NULL,
 changed_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, changed_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_settings_audit_created ON s_settings_audit(created_on DESC,id);
CREATE INDEX IF NOT EXISTS ix_settings_audit_actor ON s_settings_audit(actor_id,created_on DESC);
