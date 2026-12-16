// SPDX-License-Identifier: GPL-3.0-or-later
// Migration SQL viết tay, nhúng thẳng vào bundle. KHÔNG sửa migration đã phát hành; chỉ thêm migration mới.

export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    name: '0001_init',
    sql: /* sql */ `
CREATE TABLE stores (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  tax_code TEXT,
  timezone TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE branches (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT,
  phone TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);

CREATE TABLE roles (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
CREATE TABLE permissions (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE);
CREATE TABLE role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id),
  permission_id TEXT NOT NULL REFERENCES permissions(id),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  pin_hash TEXT,
  role_id TEXT NOT NULL REFERENCES roles(id),
  branch_id TEXT REFERENCES branches(id),
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER
);
CREATE INDEX idx_users_store ON users(store_id);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  search_text TEXT NOT NULL,
  phone TEXT,
  phone_normalized TEXT,
  id_no TEXT,
  id_issued_at INTEGER,
  height_cm INTEGER,
  weight_kg INTEGER,
  size_note TEXT,
  birth_year INTEGER,
  credit_limit_minor INTEGER,
  debt_balance_minor INTEGER NOT NULL DEFAULT 0,
  tax_code TEXT,
  address TEXT,
  note TEXT,
  blacklisted INTEGER NOT NULL DEFAULT 0,
  blacklist_reason TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);
CREATE INDEX idx_customers_phone ON customers(store_id, phone_normalized);
CREATE INDEX idx_customers_idno ON customers(store_id, id_no);

-- MẪU trang phục: bảng giá, cọc, thời gian giặt, phí giặt / bồi thường, phụ kiện kèm
CREATE TABLE asset_types (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('wedding','aodai','vest','party','costume','kids','accessory','other')),
  description TEXT,
  rate_hour_minor INTEGER CHECK (rate_hour_minor >= 0),
  rate_day_minor INTEGER NOT NULL CHECK (rate_day_minor > 0),
  rate_week_minor INTEGER CHECK (rate_week_minor >= 0),
  deposit_minor INTEGER NOT NULL DEFAULT 0,
  late_day_fee_minor INTEGER,
  cleaning_hours INTEGER NOT NULL DEFAULT 24,
  cleaning_fee_minor INTEGER NOT NULL DEFAULT 0,
  replacement_minor INTEGER NOT NULL DEFAULT 0,
  accessories_json TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);

-- Từng HIỆN VẬT (mỗi chiếc váy / bộ vest / phụ kiện có mã riêng, in nhãn QR)
CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  branch_id TEXT NOT NULL REFERENCES branches(id),
  type_id TEXT NOT NULL REFERENCES asset_types(id),
  code TEXT NOT NULL,
  code_normalized TEXT NOT NULL,
  size TEXT NOT NULL,
  color TEXT,
  search_text TEXT NOT NULL,
  condition TEXT NOT NULL DEFAULT 'good' CHECK (condition IN ('new','good','fair','worn')),
  state TEXT NOT NULL CHECK (state IN ('ready','on_rent','cleaning','repair','retired','sold','lost')),
  purchase_cost_minor INTEGER,
  rent_count INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, code_normalized)
);
CREATE INDEX idx_assets_branch ON assets(store_id, branch_id, state);
CREATE INDEX idx_assets_type ON assets(type_id, size);

-- Bộ trang phục: các mẫu thường thuê cùng nhau (BR-05)
CREATE TABLE outfit_sets (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  type_ids_json TEXT NOT NULL,
  note TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);

-- LỊCH TÀI SẢN: mọi khoảng giữ hiện vật (món trong đơn thuê, phiếu giặt / sửa). Chống trùng: BR-02.
-- Khoảng chiếm = [start_at, MAX(end_at, now nếu open_ended) + buffer_ms)
CREATE TABLE asset_holds (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  source_type TEXT NOT NULL CHECK (source_type IN ('rental','care')),
  source_id TEXT NOT NULL,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  buffer_ms INTEGER NOT NULL DEFAULT 0,
  open_ended INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('active','released')),
  created_at INTEGER NOT NULL,
  released_at INTEGER,
  CHECK (end_at > start_at)
);
CREATE INDEX idx_holds_asset ON asset_holds(asset_id, status, start_at);
CREATE INDEX idx_holds_source ON asset_holds(source_type, source_id);

CREATE TABLE shifts (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  cashier_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('open','closed')),
  opened_at INTEGER NOT NULL,
  opening_cash_minor INTEGER NOT NULL,
  closed_at INTEGER,
  expected_cash_minor INTEGER,
  counted_cash_minor INTEGER,
  diff_minor INTEGER,
  note TEXT
);
CREATE INDEX idx_shifts_status ON shifts(store_id, status);
CREATE UNIQUE INDEX uq_shifts_one_open ON shifts(store_id) WHERE status = 'open';

CREATE TABLE customer_ledger_entries (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('opening','rental_debt','debt_payment','adjust')),
  source_type TEXT,
  source_id TEXT,
  amount_minor INTEGER NOT NULL,
  shift_id TEXT REFERENCES shifts(id),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ledger_customer ON customer_ledger_entries(customer_id, created_at);

CREATE TABLE debt_payments (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  doc_no TEXT NOT NULL,
  shift_id TEXT NOT NULL REFERENCES shifts(id),
  method TEXT NOT NULL CHECK (method IN ('cash','bank_transfer')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  note TEXT,
  paid_at INTEGER NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL UNIQUE
);
CREATE INDEX idx_debt_payments_shift ON debt_payments(shift_id);

CREATE TABLE rentals (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  branch_id TEXT NOT NULL REFERENCES branches(id),
  code TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('quote','reserved','active','returned','closed','cancelled')),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  fitting_at INTEGER,
  actual_start_at INTEGER,
  actual_end_at INTEGER,
  grace_minutes INTEGER NOT NULL,
  base_minor INTEGER NOT NULL,
  discount_minor INTEGER NOT NULL DEFAULT 0,
  discount_reason TEXT,
  discount_by TEXT REFERENCES users(id),
  deposit_required_minor INTEGER NOT NULL DEFAULT 0,
  occasion TEXT,
  note TEXT,
  docs_verified_at INTEGER,
  docs_verified_by TEXT REFERENCES users(id),
  cancel_reason TEXT,
  cancelled_at INTEGER,
  cancelled_by TEXT REFERENCES users(id),
  closed_at INTEGER,
  client_key TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);
CREATE INDEX idx_rentals_status ON rentals(store_id, status, start_at);
CREATE INDEX idx_rentals_customer ON rentals(customer_id);

-- Từng MÓN của đơn: một hiện vật, bảng giá chốt (BR-04), giữ lịch riêng (BR-02), trả riêng (BR-12), đổi size (BR-11)
CREATE TABLE rental_items (
  id TEXT PRIMARY KEY,
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  type_id TEXT NOT NULL REFERENCES asset_types(id),
  status TEXT NOT NULL CHECK (status IN ('reserved','out','returned','lost','swapped','removed')),
  rate_hour_minor INTEGER,
  rate_day_minor INTEGER NOT NULL,
  rate_week_minor INTEGER,
  late_day_fee_minor INTEGER NOT NULL,
  cleaning_fee_minor INTEGER NOT NULL,
  replacement_minor INTEGER NOT NULL,
  deposit_minor INTEGER NOT NULL,
  buffer_ms INTEGER NOT NULL,
  base_minor INTEGER NOT NULL,
  handed_at INTEGER,
  returned_at INTEGER,
  return_condition TEXT CHECK (return_condition IN ('ok','dirty','damaged','lost')),
  return_note TEXT,
  replaces_item_id TEXT REFERENCES rental_items(id),
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_items_rental ON rental_items(rental_id);
CREATE INDEX idx_items_asset ON rental_items(asset_id, status);

-- Biên bản bàn giao / nhận lại (BR-09): số món, phụ kiện, tình trạng từng món, ảnh
CREATE TABLE rental_inspections (
  id TEXT PRIMARY KEY,
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  kind TEXT NOT NULL CHECK (kind IN ('handover','return','swap')),
  at INTEGER NOT NULL,
  item_count INTEGER NOT NULL,
  items_json TEXT NOT NULL DEFAULT '[]',
  accessories_json TEXT NOT NULL DEFAULT '[]',
  condition_note TEXT,
  note TEXT,
  signed_by TEXT,
  customer_confirmed INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL REFERENCES users(id)
);
CREATE INDEX idx_inspections_rental ON rental_inspections(rental_id);

CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  owner_type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  bytes BLOB NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_photos_owner ON photos(owner_type, owner_id);

-- Phụ phí / bồi thường / điều chỉnh. Không xóa: hủy bằng voided_* (BR-16). Sau khi đóng đơn chỉ thêm dòng điều chỉnh (BR-17).
CREATE TABLE rental_charges (
  id TEXT PRIMARY KEY,
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  item_id TEXT REFERENCES rental_items(id),
  kind TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  auto INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  confirmed_by_customer INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  voided_at INTEGER,
  voided_by TEXT REFERENCES users(id),
  void_reason TEXT
);
CREATE INDEX idx_charges_rental ON rental_charges(rental_id);

CREATE TABLE rental_payments (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  doc_no TEXT NOT NULL,
  shift_id TEXT REFERENCES shifts(id),
  kind TEXT NOT NULL CHECK (kind IN ('deposit','deposit_refund','payment','refund','deposit_apply','to_debt')),
  method TEXT NOT NULL CHECK (method IN ('cash','bank_transfer','card','internal')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE
);
CREATE INDEX idx_rpay_rental ON rental_payments(rental_id);
CREATE INDEX idx_rpay_shift ON rental_payments(shift_id);

-- Giấy tờ khách để lại giữ (BR-14)
CREATE TABLE rental_collaterals (
  id TEXT PRIMARY KEY,
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  kind TEXT NOT NULL,
  description TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  received_by TEXT NOT NULL REFERENCES users(id),
  returned_at INTEGER,
  returned_by TEXT REFERENCES users(id)
);
CREATE INDEX idx_collaterals_rental ON rental_collaterals(rental_id);

-- Nhật ký đơn: tạo, đặt, bàn giao, gia hạn, đổi size, trả từng phần, thu chi, hủy...
CREATE TABLE rental_events (
  id TEXT PRIMARY KEY,
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  data_json TEXT,
  created_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_events_rental ON rental_events(rental_id, created_at);

-- Phiếu GIẶT / SỬA: giữ lịch hiện vật tới khi xong (BR-18)
CREATE TABLE care_orders (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  rental_id TEXT REFERENCES rentals(id),
  code TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('laundry','repair','alteration','other')),
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('planned','in_progress','done','cancelled')),
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  started_at INTEGER,
  done_at INTEGER,
  vendor TEXT,
  estimated_cost_minor INTEGER NOT NULL DEFAULT 0,
  cost_minor INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  cancel_reason TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (store_id, code)
);
CREATE INDEX idx_care_asset ON care_orders(asset_id, status);

-- Bán thanh lý hiện vật (BR-23)
CREATE TABLE asset_sales (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  doc_no TEXT NOT NULL,
  shift_id TEXT REFERENCES shifts(id),
  method TEXT NOT NULL CHECK (method IN ('cash','bank_transfer','card')),
  price_minor INTEGER NOT NULL CHECK (price_minor >= 0),
  buyer TEXT,
  reason TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE
);
CREATE INDEX idx_sales_shift ON asset_sales(shift_id);

CREATE TABLE invoice_sequences (
  store_id TEXT NOT NULL REFERENCES stores(id),
  doc_type TEXT NOT NULL,
  business_date TEXT NOT NULL,
  last_number INTEGER NOT NULL,
  PRIMARY KEY (store_id, doc_type, business_date)
);

CREATE TABLE settings (
  store_id TEXT NOT NULL REFERENCES stores(id),
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (store_id, key)
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  actor_id TEXT,
  approver_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  metadata_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_audit_created ON audit_logs(store_id, created_at);

CREATE TABLE outbox_events (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  synced_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_outbox_pending ON outbox_events(synced_at, created_at);

CREATE TABLE idempotency_keys (
  key TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`,
  },
];
