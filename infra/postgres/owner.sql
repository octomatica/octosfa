-- Роль-владелец схемы sfa_owner (ADR-0007). Выполняет суперпользователь в базе, которой
-- sfa_owner станет владельцем; повторный запуск безопасен.
-- Переменная psql owner_password — пароль (необязательна: в CI вход по trust).
\set ON_ERROR_STOP on
SELECT 'CREATE ROLE sfa_owner' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'sfa_owner') \gexec
ALTER ROLE sfa_owner WITH LOGIN NOSUPERUSER BYPASSRLS CREATEROLE NOCREATEDB;
\if :{?owner_password}
SELECT format('ALTER ROLE sfa_owner PASSWORD %L', :'owner_password') \gexec
\endif
ALTER DATABASE :"DBNAME" OWNER TO sfa_owner;
