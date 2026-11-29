CREATE TABLE t_plan_allocation (
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  created_on TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, plan_id),
  FOREIGN KEY (user_id, plan_id) REFERENCES t_monthly_plan(user_id, id)
);
