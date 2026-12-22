import './style.css';
import { lookupAddress } from './address';
import { createDemoStore } from './demo-store';
import { h } from './dom';
import { createMap } from './map';
import {
  cityStats, daysBetween, formatDate, formatDuration, inBauru, severityLabel, SEVERITIES, today,
  TRUSTED_FIX_COUNT, type FixRequest, type Pothole, type Severity,
} from './model';
import { preparePhoto } from './photo';
import type { Session, Store } from './store';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function openStore() {
  const response = await fetch('./config.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('config.json não encontrado');
  const config = await response.json();
  const store: Store = config.supabaseUrl
    ? (await import('./supabase-store')).createSupabaseStore(config.supabaseUrl, config.supabaseKey)
    : createDemoStore();
  return { store, addressLookup: config.addressLookup !== false };
}

async function start() {
  const { store, addressLookup } = await openStore();
  let holes: Pothole[] = [];
  let session: Session | null = null;
  let filter: 'open' | 'fixed' = 'open';

  const sheet = $('sheet');
  const map = createMap($('map'), (id) => {
    const hole = holes.find((p) => p.id === id);
    if (hole) showPothole(hole);
  }, () => toast('O mapa das ruas está fora do ar. Os buracos continuam aparecendo.'));

  // ------------------------------------------------------------ apoio

  let toastTimer = 0;
  function toast(text: string) {
    const box = $('toast');
    box.textContent = text;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { box.hidden = true; }, 6000);
  }

  function fail(error: unknown) {
    console.error(error);
    const message = (error as { message?: string } | null)?.message ?? '';
    toast(!message || /fetch|network|load failed/i.test(message)
      ? 'Sem conexão com o servidor. Tente de novo.' : message);
  }

  /** Trava o botão durante a ação, para um toque duplo não enviar duas vezes. */
  function action(label: string, className: string, run: () => Promise<void>) {
    const button = h('button', { type: 'button', class: className }, label);
    button.addEventListener('click', async () => {
      button.disabled = true;
      try { await run(); } catch (error) { fail(error); } finally { button.disabled = false; }
    });
    return button;
  }

  let returnFocus: Element | null = null;
  function openSheet(title: string, ...content: (Node | string | null)[]) {
    if (sheet.hidden) returnFocus = document.activeElement;
    const close = h('button', { type: 'button', class: 'close', 'aria-label': 'Fechar' }, '✕');
    close.addEventListener('click', closeSheet);
    sheet.replaceChildren(h('div', { class: 'sheet-head' }, h('h2', {}, title), close), ...content.filter((x) => x !== null));
    sheet.hidden = false;
    sheet.scrollTop = 0;
    sheet.focus({ preventScroll: true });
  }
  function closeSheet() {
    sheet.hidden = true;
    sheet.replaceChildren();
    if (returnFocus instanceof HTMLElement) returnFocus.focus();
  }
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!sheet.hidden) closeSheet();
    else setPicking(false);
  });

  async function refresh() {
    holes = await store.list();
    draw();
    await refreshRequests();
  }
  function draw() {
    map.show(holes.filter((p) => (filter === 'open') === !p.fixed_on));
  }

  let requests: FixRequest[] = [];
  async function refreshRequests() {
    requests = session?.isAdmin ? await store.pendingRequests() : [];
    const count = new Set(requests.map((r) => r.pothole_id)).size;
    const button = $('requests-button');
    button.hidden = !session?.isAdmin;
    button.textContent = `Pedidos (${count})`;
  }

  // ------------------------------------------------------------ conta

  function showSignIn(reason: string) {
    if (store.demo) {
      openSheet('Entrar', h('p', {}, `${reason} No site de verdade, aqui aparece o login com Google.`),
        action('Testar como visitante', 'primary', async () => { await store.signIn(); closeSheet(); }),
        action('Testar como administrador', '', async () => { await store.signIn(true); closeSheet(); }));
    } else {
      openSheet('Entrar', h('p', {}, reason),
        h('p', { class: 'muted' }, 'Seu nome e e-mail não aparecem para os outros usuários.'),
        action('Entrar com Google', 'primary', () => store.signIn()));
    }
  }

  $('account-button').addEventListener('click', () => {
    if (!session) return showSignIn('Entre para cadastrar buracos e avisar consertos.');
    openSheet('Sua conta', h('p', {}, session.name), session.isAdmin ? h('p', { class: 'muted' }, 'Administrador') : null,
      action('Sair', '', async () => { await store.signOut(); closeSheet(); }));
  });

  store.onSession((next) => {
    session = next;
    $('account-button').textContent = next ? 'Conta' : 'Entrar';
    refreshRequests().catch(fail);
  });

  // ------------------------------------------------------------ campos

  function photoField(label: string) {
    const input = h('input', { type: 'file', accept: 'image/*' });
    const field = h('label', {}, label, input,
      h('small', {}, 'A foto fica pública. Evite mostrar rostos e placas de carro.'));
    return { field, read: async () => (input.files?.[0] ? preparePhoto(input.files[0]) : null) };
  }

  function dateField(label: string, min: string, hint?: string) {
    const input = h('input', { type: 'date', required: '', min, max: today(), value: today() });
    return { input, field: h('label', {}, label, input, hint ? h('small', {}, hint) : null) };
  }

  function form(submitLabel: string, submit: () => Promise<void>, ...content: (Node | string)[]) {
    const button = h('button', { class: 'primary' }, submitLabel);
    const element = h('form', {}, ...content, button);
    element.addEventListener('submit', async (event) => {
      event.preventDefault();
      button.disabled = true;
      try { await submit(); } catch (error) { fail(error); } finally { button.disabled = false; }
    });
    return element;
  }

  // ------------------------------------------------------------ cadastro

  function setPicking(on: boolean) {
    map.setPicking(on);
    $('crosshair').hidden = $('picker').hidden = !on;
    $('add-button').hidden = $('filter').hidden = on;
  }

  $('add-button').addEventListener('click', () => {
    if (!session) return showSignIn('Para evitar cadastros falsos, é preciso entrar antes de adicionar um buraco.');
    closeSheet();
    setPicking(true);
  });
  $('pick-cancel').addEventListener('click', () => setPicking(false));
  $('pick-confirm').addEventListener('click', () => {
    const { lng, lat } = map.center();
    if (!inBauru(lng, lat)) return toast('Escolha um local dentro de Bauru.');
    setPicking(false);
    showNewPothole(lng, lat);
  });

  function showNewPothole(lng: number, lat: number) {
    const severity = h('fieldset', { class: 'severity' }, h('legend', {}, 'Gravidade'),
      ...SEVERITIES.map((s) => h('label', {},
        h('input', { type: 'radio', name: 'severity', value: s.id, required: '' }),
        h('span', {}, h('b', {}, s.label), h('small', {}, s.hint)))));
    const since = dateField('Existe desde quando?', '1980-01-01', 'Se não souber o dia certo, coloque uma data aproximada.');
    const photo = photoField('Foto (opcional)');
    const street = h('input', { maxlength: '120', autocomplete: 'off' });
    const district = h('input', { maxlength: '80', autocomplete: 'off' });
    const note = h('textarea', { maxlength: '300', rows: '2' });

    if (addressLookup) {
      street.placeholder = district.placeholder = 'Procurando...';
      lookupAddress(lng, lat).then((found) => {
        street.value ||= found.street?.slice(0, 120) ?? '';
        district.value ||= found.district?.slice(0, 80) ?? '';
      }).catch(console.warn).finally(() => { street.placeholder = district.placeholder = ''; });
    }

    const element = form('Salvar buraco', async () => {
      const chosen = new FormData(element).get('severity') as Severity;
      const id = await store.add({
        lng, lat, severity: chosen, since: since.input.value, street: street.value.trim() || null,
        district: district.value.trim() || null, note: note.value.trim() || null,
      }, await photo.read());
      closeSheet();
      setFilter('open');
      toast('Buraco adicionado. Obrigado!');
      await refresh();
      const added = holes.find((p) => p.id === id);
      if (added) showPothole(added);
    }, severity, since.field, photo.field,
      h('label', {}, 'Rua (opcional)', street), h('label', {}, 'Bairro (opcional)', district),
      h('label', {}, 'Observação (opcional)', note));
    openSheet('Novo buraco', element);
  }

  // ------------------------------------------------------------ detalhes

  function placeName(p: Pothole) {
    return [p.street, p.district].filter(Boolean).join(', ') || 'Local sem endereço';
  }
  function photoOf(path: string, alt: string) {
    return h('img', { src: store.photoUrl(path), alt, loading: 'lazy' });
  }

  function showPothole(p: Pothole) {
    map.focus(p.lng, p.lat);
    const time = formatDuration(p.since, p.fixed_on ?? today());
    const others = p.pending_fixes === 1 ? '1 pessoa avisou' : `${p.pending_fixes} pessoas avisaram`;
    openSheet(placeName(p),
      h('p', {}, h('span', { class: `tag ${p.fixed_on ? 'fixed' : p.severity}` },
        p.fixed_on ? '✓ Consertado' : severityLabel(p.severity))),
      h('p', { class: 'time' }, h('span', {}, p.fixed_on ? 'Ficou aberto por' : 'Aberto há'), h('strong', {}, time)),
      h('p', { class: 'muted' }, `Desde ${formatDate(p.since)}`,
        p.fixed_on ? ` até ${formatDate(p.fixed_on)}, gravidade ${severityLabel(p.severity).toLowerCase()}` : ''),
      p.photo_path ? photoOf(p.photo_path, 'Foto do buraco') : null,
      p.note ? h('p', {}, p.note) : null,
      p.pending_fixes ? h('p', { class: 'notice' }, `${others} que foi consertado. Aguardando o administrador.`) : null,
      p.fixed_on ? null : action('Foi consertado', 'primary', async () => showFixForm(p)),
      session?.isAdmin ? adminActions(p) : null);
  }

  function adminActions(p: Pothole) {
    return h('div', { class: 'row admin' },
      p.fixed_on ? action('Reabrir', '', async () => {
        await store.reopen(p.id);
        closeSheet();
        toast('Buraco reaberto.');
        await refresh();
      }) : null,
      action('Apagar cadastro', 'danger', async () => {
        openSheet('Apagar este cadastro?', h('p', {}, `${placeName(p)}. Isso não pode ser desfeito.`),
          action('Apagar', 'danger', async () => {
            await store.remove(p.id);
            closeSheet();
            toast('Cadastro apagado.');
            await refresh();
          }),
          action('Voltar', '', async () => showPothole(p)));
      }));
  }

  function showFixForm(p: Pothole) {
    if (!session) return showSignIn('Entre para avisar que o buraco foi consertado.');
    const date = dateField('Quando foi consertado?', p.since);
    const photo = photoField('Foto do conserto (opcional)');
    openSheet('Foi consertado?', h('p', {}, placeName(p)), form('Enviar aviso', async () => {
      await store.requestFix(p.id, date.input.value, await photo.read());
      closeSheet();
      toast('Aviso enviado. O buraco sai do mapa quando o administrador confirmar.');
      await refresh();
    }, date.field, photo.field));
  }

  // ------------------------------------------------------------ administrador

  function showRequests() {
    const groups = new Map<string, FixRequest[]>();
    for (const r of requests) groups.set(r.pothole_id, [...(groups.get(r.pothole_id) ?? []), r]);
    const sorted = [...groups].sort((a, b) => b[1].length - a[1].length);
    const cards = sorted.map(([id, list]) => {
      const p = holes.find((x) => x.id === id);
      if (!p) return null;
      const date = dateField('Data do conserto', p.since);
      date.input.value = list.map((r) => r.fixed_on).sort()[0];
      const review = async (fixedOn: string | null) => {
        await store.reviewFix(id, fixedOn);
        toast(fixedOn ? 'Conserto confirmado.' : 'Pedidos recusados. O buraco continua aberto.');
        await refresh();
        showRequests();
      };
      const place = h('button', { type: 'button', class: 'link' }, placeName(p));
      place.addEventListener('click', () => showPothole(p));
      return h('li', { class: 'card' }, place,
        h('p', {}, list.length === 1 ? '1 pessoa avisou' : `${list.length} pessoas avisaram`,
          list.length >= TRUSTED_FIX_COUNT ? h('span', { class: 'tag fixed' }, 'Confiável') : null),
        ...list.filter((r) => r.photo_path).map((r) => photoOf(r.photo_path!, 'Foto do conserto')),
        date.field,
        h('div', { class: 'row' },
          action('Recusar', '', () => review(null)),
          action('Aceitar', 'primary', async () => {
            if (date.input.reportValidity()) await review(date.input.value);
          })));
    });
    openSheet('Pedidos de conserto', cards.length ? h('ul', { class: 'cards' }, ...cards)
      : h('p', { class: 'muted' }, 'Nenhum pedido esperando.'));
  }
  $('requests-button').addEventListener('click', () => { refresh().then(showRequests).catch(fail); });

  // ------------------------------------------------------------ painel

  function showStats() {
    const s = cityStats(holes);
    const tile = (label: string, value: string) =>
      h('div', { class: 'tile' }, h('span', {}, label), h('strong', {}, value));
    const bars = (rows: { name: string; count: number }[]) => {
      const max = Math.max(1, ...rows.map((r) => r.count));
      return h('ul', { class: 'bars' }, ...rows.map((r) => {
        const bar = h('i', {});
        bar.style.width = `${(r.count / max) * 100}%`;
        return h('li', {}, h('span', {}, r.name), h('div', {}, bar, h('b', {}, String(r.count))));
      }));
    };
    const days = s.averageDaysToFix;
    let oldest: HTMLElement | null = null;
    if (s.oldest) {
      const hole = s.oldest;
      oldest = h('button', { type: 'button', class: 'link' },
        `${placeName(hole)}: aberto há ${formatDuration(hole.since, today())}`);
      oldest.addEventListener('click', () => showPothole(hole));
    }
    openSheet('Painel da cidade',
      h('div', { class: 'tiles' }, tile('Abertos', String(s.open)), tile('Consertados', String(s.fixed)),
        tile('Média até o conserto', days === null ? 'Sem dados' : days === 1 ? '1 dia' : `${days} dias`),
        tile('Novos em 30 dias', String(holes.filter((p) => daysBetween(today(new Date(p.created_at)), today()) < 30).length))),
      oldest ? h('h3', {}, 'Aberto há mais tempo') : null, oldest,
      h('h3', {}, 'Abertos por gravidade'), bars(s.bySeverity.map((x) => ({ name: x.label, count: x.count }))),
      s.byDistrict.length ? h('h3', {}, 'Bairros com mais buracos abertos') : null,
      s.byDistrict.length ? bars(s.byDistrict) : null,
      s.withoutDistrict ? h('p', { class: 'muted' }, `Sem bairro informado: ${s.withoutDistrict}`) : null);
  }
  $('stats-button').addEventListener('click', showStats);

  // ------------------------------------------------------------ filtro

  function setFilter(next: typeof filter) {
    filter = next;
    for (const button of document.querySelectorAll<HTMLButtonElement>('#filter button')) {
      button.setAttribute('aria-pressed', String(button.dataset.filter === next));
    }
    draw();
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('#filter button')) {
    button.addEventListener('click', () => setFilter(button.dataset.filter as typeof filter));
  }

  $('demo-banner').hidden = !store.demo;
  await refresh().catch(fail);
}

start().catch((error) => {
  console.error(error);
  const box = $('toast');
  box.textContent = 'O site não conseguiu abrir. Recarregue a página.';
  box.hidden = false;
});
