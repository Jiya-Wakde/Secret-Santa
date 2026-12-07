import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'

const migrationUrl = new URL('../supabase/migrations/20261206000100_initial_schema.sql', import.meta.url)
const configUrl = new URL('../supabase/config.toml', import.meta.url)

describe('Supabase migration security contract', () => {
  it('enables RLS for every exposed application table', async () => {
    const sql = (await readFile(migrationUrl, 'utf8')).toLowerCase()
    const tables = [
      'profiles', 'private_addresses', 'exchange_groups', 'group_members',
      'packets', 'assignments', 'messages', 'private_message_audit',
      'notification_subscriptions',
    ]
    for (const table of tables) {
      expect(sql).toContain('alter table public.' + table + ' enable row level security')
    }
  })

  it('keeps sender identity out of recipient-facing messages', async () => {
    const sql = (await readFile(migrationUrl, 'utf8')).toLowerCase()
    const start = sql.indexOf('create table public.messages (')
    const end = sql.indexOf('\n);', start)
    const definition = sql.slice(start, end)
    expect(definition).not.toContain('sender_id')
    expect(sql).toContain('create policy messages_read_recipient')
    expect(sql).toContain('using(private.is_verified_user() and recipient_id=auth.uid())')
    expect(sql).toContain('private_message_audit,public.notification_subscriptions from public,anon,authenticated')
  })

  it('binds private audit identity and recipient to the exact message and assignment', async () => {
    const sql = (await readFile(migrationUrl, 'utf8')).toLowerCase()
    expect(sql).toContain('foreign key(message_id,group_id,recipient_id)')
    expect(sql).toContain('references public.messages(id,group_id,recipient_id)')
    expect(sql).toContain('foreign key(group_id,sender_id,recipient_id)')
    expect(sql).toContain('references public.assignments(group_id,giver_id,recipient_id)')
  })

  it('has uniqueness and self-assignment constraints for the matching', async () => {
    const sql = (await readFile(migrationUrl, 'utf8')).toLowerCase()
    const start = sql.indexOf('create table public.assignments (')
    const end = sql.indexOf('\n);', start)
    const assignment = sql.slice(start, end)
    expect(assignment).toContain('primary key(group_id,giver_id)')
    expect(assignment).toContain('unique(group_id,recipient_id)')
    expect(assignment).toContain('unique(group_id,packet_id)')
    expect(assignment).toContain('check(giver_id<>recipient_id)')
  })

  it('sets safe search_path and excludes private schema from the Data API', async () => {
    const sql = (await readFile(migrationUrl, 'utf8')).replace(/^--.*$/gm, '')
    const config = await readFile(configUrl, 'utf8')
    const functions = [...sql.matchAll(/security definer/gi)]
    const paths = [...sql.matchAll(/set search_path=''/gi)]
    expect(functions.length).toBeGreaterThan(0)
    expect(paths.length).toBe(functions.length)
    expect(sql).toMatch(/revoke all on schema private from public,anon,authenticated/i)
    expect(config).toContain('schemas = ["public", "graphql_public"]')
    expect(config).not.toContain('"private"')
  })
})

