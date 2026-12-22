import { createClient, type Session as AuthSession } from '@supabase/supabase-js';
import type { FixRequest, Pothole } from './model';
import type { Store } from './store';

const COLUMNS =
  'id,lat,lng,severity,since,street,district,note,photo_path,fixed_on,pending_fixes,created_at';
const PAGE = 1000;

export function createSupabaseStore(url: string, key: string): Store {
  const db = createClient(url, key);

  /** O Supabase devolve no máximo 1000 linhas por consulta. */
  async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: Error | null }>) {
    const rows: T[] = [];
    for (;;) {
      const { data, error } = await page(rows.length, rows.length + PAGE - 1);
      if (error) throw error;
      const batch = data as T[];
      rows.push(...batch);
      if (batch.length < PAGE) return rows;
    }
  }

  async function upload(photo: Blob | null) {
    if (!photo) return null;
    const path = `${crypto.randomUUID()}.jpg`;
    const { error } = await db.storage.from('fotos').upload(path, photo, { contentType: 'image/jpeg' });
    if (error) throw error;
    return path;
  }

  async function call(name: string, args: Record<string, unknown>) {
    const { error } = await db.rpc(name, args);
    if (error) throw error;
  }

  return {
    demo: false,
    onSession(callback) {
      let latest = 0;
      const update = async (session: AuthSession | null) => {
        const turn = ++latest;
        if (!session) return callback(null);
        const { data } = await db.rpc('is_admin');
        if (turn !== latest) return;
        const name = session.user.user_metadata.full_name ?? session.user.email ?? 'Conta';
        callback({ name, isAdmin: data === true });
      };
      // Chamadas ao banco dentro deste aviso travam a biblioteca, por isso o setTimeout.
      db.auth.onAuthStateChange((_event, session) => { setTimeout(() => update(session), 0); });
    },
    async signIn() {
      const { error } = await db.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: location.origin + location.pathname },
      });
      if (error) throw error;
    },
    async signOut() {
      const { error } = await db.auth.signOut({ scope: 'local' });
      if (error) throw error;
    },
    list: () => all<Pothole>((from, to) =>
      db.from('potholes').select(COLUMNS).order('created_at').order('id').range(from, to)),
    async add(hole, photo) {
      const photo_path = await upload(photo);
      const { data, error } = await db.from('potholes').insert({ ...hole, photo_path }).select('id').single();
      if (error) throw error;
      return data.id;
    },
    async requestFix(id, fixedOn, photo) {
      await call('request_fix', { p_pothole: id, p_fixed_on: fixedOn, p_photo: await upload(photo) });
    },
    pendingRequests: () => all<FixRequest>((from, to) =>
      db.from('fix_requests').select('id,pothole_id,fixed_on,photo_path,created_at')
        .eq('status', 'pending').order('created_at').order('id').range(from, to)),
    reviewFix: (id, fixedOn) => call('review_fix', { p_pothole: id, p_fixed_on: fixedOn }),
    reopen: (id) => call('reopen_pothole', { p_pothole: id }),
    async remove(id) {
      const { error } = await db.from('potholes').delete().eq('id', id);
      if (error) throw error;
    },
    photoUrl: (path) => db.storage.from('fotos').getPublicUrl(path).data.publicUrl,
  };
}
