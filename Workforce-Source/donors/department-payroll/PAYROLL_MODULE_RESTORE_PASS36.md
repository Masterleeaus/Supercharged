# Payroll Module Restore Package - PASS36

This is the full upgraded Payroll module rebuilt from the latest patched TitanPro tree.

## Migration/schema hardening completed
- Scanned 45 Payroll migration files.
- Updated migrations for Laravel 12 / current schema compatibility.
- Added `Schema::hasTable()` guards to table creation.
- Added `Schema::hasColumn()` guards to add-column migrations.
- Numeric Payroll fields default to `0` when added to existing tables.
- Boolean fields default to `false`.
- String/date/json/foreign-id additions are nullable-safe.
- Duplicate seed inserts converted to `insertOrIgnore()`.
- Legacy module/site settings references guarded for compatibility.

## Patched files
- `Modules/Payroll/Database/Migrations/2022_08_18_071222_alter_in_salary_components_table.php`
- `Modules/Payroll/Database/Migrations/2022_11_24_071222_alter_currency_id_payroll_setting_table.php`
- `Modules/Payroll/Database/Migrations/2023_01_01_071222_salary_tds_company_table.php`

## Install

Extract this ZIP into your project root so it restores:

`Modules/Payroll`

Then run:

```bash
php artisan optimize:clear
php artisan migrate --force
```
