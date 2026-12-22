import { today, type FixRequest, type Pothole, type Severity } from './model';
import type { Session, Store } from './store';

const KEY = 'buracos-demo-v1';

interface Data {
  potholes: Pothole[];
  requests: (FixRequest & { mine?: boolean })[];
  session: Session | null;
}

const daysAgo = (n: number) => today(new Date(Date.now() - n * 86_400_000));

function sample(): Data {
  // Dados inventados, só para mostrar como o site funciona.
  const rows: [number, number, Severity, number, string, number | null][] = [
    [-22.3155, -49.0702, 'perigoso', 212, 'Centro', null],
    [-22.3189, -49.0661, 'medio', 34, 'Centro', null],
    [-22.3268, -49.0588, 'leve', 9, 'Vila Exemplo', null],
    [-22.3342, -49.0509, 'perigoso', 61, 'Jardim Exemplo', null],
    [-22.3349, -49.0523, 'medio', 60, 'Jardim Exemplo', null],
    [-22.3401, -49.0655, 'leve', 420, 'Jardim Exemplo', null],
    [-22.3052, -49.0812, 'medio', 3, 'Vila Exemplo', null],
    [-22.3221, -49.0801, 'perigoso', 95, 'Centro', 12],
    [-22.3098, -49.0555, 'leve', 48, 'Vila Exemplo', 30],
  ];
  const potholes = rows.map(([lat, lng, severity, age, district, fixed], i): Pothole => ({
    id: `demo-${i}`, lat, lng, severity, since: daysAgo(age), street: `Rua Fictícia ${i + 1}`, district,
    note: null, photo_path: null, fixed_on: fixed === null ? null : daysAgo(fixed),
    pending_fixes: i === 1 ? 3 : i === 3 ? 1 : 0, created_at: new Date(Date.now() - i * 1000).toISOString(),
  }));
  const request = (id: string, hole: number, age: number): FixRequest => ({
    id, pothole_id: `demo-${hole}`, fixed_on: daysAgo(age), photo_path: null, created_at: new Date().toISOString(),
  });
  return {
    potholes,
    requests: [request('a', 1, 2), request('b', 1, 2), request('c', 1, 1), request('d', 3, 0)],
    session: null,
  };
}

const toDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/** Funciona sem servidor: tudo fica neste navegador. */
export function createDemoStore(): Store {
  let data: Data;
  try {
    data = JSON.parse(localStorage.getItem(KEY)!) ?? sample();
  } catch {
    data = sample();
  }
  let notify: (session: Session | null) => void = () => {};
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      // Sem espaço ou armazenamento bloqueado: a demonstração segue só na memória.
    }
  };
  const find = (id: string) => {
    const hole = data.potholes.find((p) => p.id === id);
    if (!hole) throw new Error('Buraco não encontrado');
    return hole;
  };

  return {
    demo: true,
    onSession(callback) {
      notify = callback;
      callback(data.session);
    },
    async signIn(asAdmin = false) {
      data.session = { name: asAdmin ? 'Administrador (teste)' : 'Visitante (teste)', isAdmin: asAdmin };
      save();
      notify(data.session);
    },
    async signOut() {
      data.session = null;
      save();
      notify(null);
    },
    list: async () => structuredClone(data.potholes),
    async add(hole, photo) {
      const id = crypto.randomUUID();
      data.potholes.push({
        ...hole, id, photo_path: photo && (await toDataUrl(photo)), fixed_on: null, pending_fixes: 0,
        created_at: new Date().toISOString(),
      });
      save();
      return id;
    },
    async requestFix(id, fixedOn, photo) {
      const hole = find(id);
      if (data.requests.some((r) => r.pothole_id === id && r.mine)) {
        throw new Error('Você já avisou sobre este buraco');
      }
      data.requests.push({
        id: crypto.randomUUID(), pothole_id: id, fixed_on: fixedOn, mine: true,
        photo_path: photo && (await toDataUrl(photo)), created_at: new Date().toISOString(),
      });
      hole.pending_fixes++;
      save();
    },
    pendingRequests: async () => structuredClone(data.requests),
    async reviewFix(id, fixedOn) {
      const hole = find(id);
      hole.pending_fixes = 0;
      if (fixedOn) hole.fixed_on = fixedOn;
      data.requests = data.requests.filter((r) => r.pothole_id !== id);
      save();
    },
    async reopen(id) {
      find(id).fixed_on = null;
      save();
    },
    async remove(id) {
      data.potholes = data.potholes.filter((p) => p.id !== id);
      data.requests = data.requests.filter((r) => r.pothole_id !== id);
      save();
    },
    photoUrl: (path) => path,
  };
}
