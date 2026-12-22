import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, expect, test } from 'vitest';

// Roda o schema.sql num Postgres de verdade, com o mínimo do Supabase imitado.
const db = new PGlite();
const user = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
const ADMIN = user(9);

async function as(id: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; select set_config('test.uid', '${id ?? ''}', false); set role ${id ? 'authenticated' : 'anon'}`);
  try {
    return (await db.query<Record<string, any>>(sql, params)).rows;
  } finally {
    await db.exec('reset role');
  }
}
const insert = `insert into potholes (lat, lng, severity, since) values (-22.31, -49.06, 'leve', today_bauru() - 40) returning id`;
const newHole = async () => (await as(user(1), insert))[0].id as string;
const read = async (id: string) =>
  (await as(null, 'select fixed_on::text, pending_fixes from potholes where id = $1', [id]))[0];

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text,
      owner_id text default auth.uid()::text, created_at timestamptz default now());
    alter table storage.objects enable row level security;
    grant usage on schema public, auth, storage to anon, authenticated;
    grant all on storage.objects to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;
  `);
  const schema = readFileSync('supabase/schema.sql', 'utf8');
  await db.exec(schema);
  await db.exec(schema);
  for (const n of [1, 2, 3, 9]) await db.query('insert into auth.users values ($1)', [user(n)]);
  await db.query('insert into admins values ($1)', [ADMIN]);
});

test('sem login só dá para ver', async () => {
  const id = await newHole();
  expect(await read(id)).toEqual({ fixed_on: null, pending_fixes: 0 });
  await expect(as(null, insert)).rejects.toThrow(/permission denied/);
  await expect(as(null, 'select request_fix($1, today_bauru())', [id])).rejects.toThrow(/permission denied/);
});

test('ninguém vê quem cadastrou nem altera o buraco direto', async () => {
  const id = await newHole();
  await expect(as(user(2), 'select created_by from potholes')).rejects.toThrow(/permission denied/);
  await expect(as(user(1), 'update potholes set fixed_on = today_bauru()')).rejects.toThrow(/permission denied/);
  await expect(as(user(2), 'select user_id from fix_requests')).rejects.toThrow(/permission denied/);
  await expect(as(user(1), 'insert into admins values ($1)', [user(1)])).rejects.toThrow(/permission denied/);
  await as(user(1), 'delete from potholes where id = $1', [id]);
  expect(await read(id)).toBeTruthy();
});

test('valida gravidade, local e data', async () => {
  const add = (lat: number, severity: string | null, since: string) =>
    as(user(1), 'insert into potholes (lat, lng, severity, since) values ($1, -49.06, $2, $3)', [lat, severity, since]);
  await expect(add(-22.31, null, '2026-01-01')).rejects.toThrow();
  await expect(add(-23.55, 'leve', '2026-01-01')).rejects.toThrow(/check constraint/);
  await expect(add(-22.31, 'leve', '2999-01-01')).rejects.toThrow('Data inválida');
  await add(-22.31, 'leve', '2015-03-10');
});

test('três avisos não consertam sozinhos; o administrador aceita', async () => {
  const id = await newHole();
  for (const n of [1, 2, 3]) await as(user(n), 'select request_fix($1, today_bauru() - 1)', [id]);
  await expect(as(user(1), 'select request_fix($1, today_bauru() - 1)', [id])).rejects.toThrow('já avisou');
  expect(await read(id)).toEqual({ fixed_on: null, pending_fixes: 3 });
  await expect(as(user(1), 'select review_fix($1, today_bauru())', [id])).rejects.toThrow('administrador');
  expect(await as(user(1), 'select id from fix_requests')).toHaveLength(0);
  expect(await as(ADMIN, 'select id from fix_requests where pothole_id = $1', [id])).toHaveLength(3);
  await as(ADMIN, 'select review_fix($1, today_bauru() - 1)', [id]);
  const after = await read(id);
  expect(after.fixed_on).toBeTruthy();
  expect(after.pending_fixes).toBe(0);
  await as(ADMIN, 'select reopen_pothole($1)', [id]);
  expect((await read(id)).fixed_on).toBeNull();
});

test('recusar mantém aberto e permite avisar de novo', async () => {
  const id = await newHole();
  await as(user(1), 'select request_fix($1, today_bauru())', [id]);
  await as(ADMIN, 'select review_fix($1)', [id]);
  expect(await read(id)).toEqual({ fixed_on: null, pending_fixes: 0 });
  await as(user(1), 'select request_fix($1, today_bauru())', [id]);
  expect((await read(id)).pending_fixes).toBe(1);
});

test('fotos só com login e com nome válido', async () => {
  const upload = (id: string | null, name: string) =>
    as(id, `insert into storage.objects (bucket_id, name) values ('fotos', $1)`, [name]);
  await upload(user(1), `${user(1)}.jpg`);
  await expect(upload(null, `${user(2)}.jpg`)).rejects.toThrow(/row-level security/);
  await expect(upload(user(1), 'virus.html')).rejects.toThrow(/row-level security/);
});
