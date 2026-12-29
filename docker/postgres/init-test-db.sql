-- Create the dedicated test database idempotently during container bootstrap.
SELECT 'CREATE DATABASE mini_airbnb_test'
WHERE NOT EXISTS (
  SELECT FROM pg_database WHERE datname = 'mini_airbnb_test'
)\gexec
