import { HardDriveDownload, X } from 'lucide'
import { T, fmtDate, h, ibtn, icon, toast } from './util.js'
import { flush, host, onHost } from './store.js'

const few = (n, one, two, some, many) => n === 1 ? one : n === 2 ? two : n < 11 ? `${n} ${some}` : `${n} ${many}`
const nPages = n => T(few(n, 'صفحة واحدة', 'صفحتان', 'صفحات', 'صفحة'), n === 1 ? '1 page' : `${n} pages`)
const nFiles = n => T(few(n, 'ملف واحد', 'ملفان', 'ملفات', 'ملفاً'), n === 1 ? '1 file' : `${n} files`)
const when = ms => fmtDate(ms, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })

/** Settings > Backup: the second place, and the way back from it. */
export async function backupBox() {
  if (document.querySelector('.backup')) return
  const top = h('div'), days = h('div'), bar = h('progress', { hidden: true }), say = h('p', { role: 'status' })
  let busy = false
  const d = h('dialog.backup', { onclose: () => { onHost('backup', null); d.remove() }, onclick: e => e.target === d && !busy && d.close(), oncancel: e => busy === 'restore' && e.preventDefault() },
    h('header', icon(HardDriveDownload, 20), h('b', T('النسخة الاحتياطية', 'Backup')), ibtn(X, T('أغلق', 'Close'), () => busy === 'restore' || d.close())), top, bar, say, days)
  document.body.append(d); d.showModal()
  onHost('backup', ({ done, all }) => { bar.hidden = false; bar.max = all; bar.value = done })

  /** One thing at a time; whatever goes wrong is said here in plain words. */
  const run = (kind, text, wrong, f) => async () => {
    if (busy) return
    busy = kind; say.className = ''; say.textContent = text
    for (const b of d.querySelectorAll('div button')) b.disabled = true
    try { await f(); if (busy === kind) say.textContent = '' } catch (e) { say.className = 'warn'; say.textContent = wrong(e) }
    busy = false; bar.hidden = true
    for (const b of days.querySelectorAll('button')) b.disabled = false
    await draw()
    if (kind === 'save' || kind === 'off') await offer({})
  }
  const pass = label => h('input', { type: 'password', required: true, autocomplete: 'off', 'aria-label': label, placeholder: label, dir: 'auto' })
  /** The password form. `twice` is for a new password. */
  const wordForm = (ok, twice, then) => {
    const a = pass(T('كلمة السر', 'Password')), b = twice && pass(T('كلمة السر مرة أخرى', 'Password again'))
    if (twice) a.minLength = 8
    const bad = t => { say.className = 'warn'; say.textContent = t; a.focus() }
    return h('form.word', { noValidate: true, onsubmit: e => {
      e.preventDefault()
      if (busy) return
      if (twice && a.value.length < 8) return bad(T('اكتب 8 أحرف على الأقل.', 'Use at least 8 characters.'))
      if (twice && a.value !== b.value) return bad(T('الكلمتان مختلفتان. اكتبهما من جديد.', 'The two do not match. Type them again.'))
      if (a.value) then(a.value)
    } }, a, b || '', h('button.pri', ok))
  }
  const wrongWord = () => T('كلمة السر غير صحيحة.', 'That password is wrong.')
  const setWord = (word, change) => run('save', T('جارٍ قفل النسخة… قد يستغرق ذلك وقتاً إذا كانت ملفاتك كبيرة.', 'Locking the backup. This can take a while if your files are large.'), e => e.message === 'password' ? wrongWord() : noPlace(), async () => { await host('backup', { word, change: +(change === true) }); await save() })()
  const newWord = change => {
    say.textContent = ''
    const f = wordForm(change ? T('غيّرها', 'Change it') : T('اقفلها', 'Lock it'), true, w => setWord(w, change))
    top.replaceChildren(h('p', change ? T('تفتح الكلمة الجديدة كل ما في هذا المكان، ولا تعود القديمة تفتح شيئاً. لا تحتاج إلى تذكّر القديمة.', 'The new password opens everything in this place, and the old one no longer opens anything. You do not need to remember the old one.') : T('ستحتاج كلمة السر لتسترجع النسخة على جهاز آخر. لا يسألك عنها كشكول على هذا الجهاز.', 'You will need the password to restore on another computer. Kashkool does not ask for it on this one.')),
      h('p.warn', T('إذا نسيتها فلا أحد يستطيع فتح النسخة، ولا نحن. اكتبها في مكان آمن خارج هذا الجهاز.', 'If you forget it, nobody can open the backup, not even us. Write it down somewhere safe, away from this computer.')), f, h('div.acts2', h('button.tag', { onclick: () => { say.textContent = ''; draw() } }, T('رجوع', 'Back'))))
    f.querySelector('input').focus()
  }
  const noPlace = () => T('تعذّر الحفظ في هذا المكان. تأكد أن القرص متصل وفيه مساحة كافية، ثم جرّب مرة أخرى.', 'Could not save there. Check that the disk is connected and has enough space, then try again.')
  const save = async () => { if (!(await flush()).every(Boolean)) throw Error('unsaved'); await host('backup', { now: 1 }) }
  const saving = T('جارٍ حفظ النسخة… يمكنك إغلاق هذه النافذة ومتابعة عملك.', 'Saving the backup. You can close this and go on working.')
  const now = run('save', saving, noPlace, save)
  const pick = run('save', '', e => e.message === 'inside' ? T('هذا المكان داخل مجلد كشكول نفسه. اختر مكاناً آخر.', 'That is inside Kashkool’s own folder. Choose another place.') : noPlace(), async () => {
    const was = (await host('backup')).folder, s = await host('backup', { pick: 1 })
    if (s.folder && !s.shut && (s.folder !== was || !s.at)) { say.textContent = saving; await save() }
  })

  async function draw() {
    const s = await host('backup')
    if (!s.folder) return top.replaceChildren(
      h('p', T('يحفظ كشكول كل صفحاتك وصورك وملفاتك في مكان ثانٍ أيضاً، فلا يضيع شيء إذا تعطّل هذا الجهاز.', 'Kashkool also keeps all your pages, pictures and files in a second place, so nothing is lost if this computer fails.')),
      h('p.muted', T('اختر قرصاً خارجياً، أو مجلداً يتزامن مع خدمة سحابية تستخدمها.', 'Choose an external disk, or a folder that your cloud service syncs.')),
      h('div.acts2', h('button.pri', { onclick: pick }, T('اختر المكان', 'Choose the place'))))
    const line = !s.here ? h('p.warn', T('المكان غير متصل الآن. وصّل القرص، وسيكمل كشكول الحفظ تلقائياً.', 'That place is not connected now. Connect the disk and Kashkool will go on by itself.'))
      : h('p', s.at ? T('آخر نسخة: ', 'Last backup: ') + when(s.at) + (s.changed ? '' : T('، ولم يتغيّر شيء بعدها.', ', and nothing has changed since.')) : T('لم تُحفظ أي نسخة بعد.', 'Nothing saved yet.'))
    top.replaceChildren(
      h('p.where', { dir: 'ltr' }, s.folder), line,
      s.shut ? h('p.warn', T('هذا المكان مقفل بكلمة سر. اكتبها ليكمل كشكول الحفظ فيه.', 'This place is locked with a password. Type it so Kashkool can go on saving there.')) : s.locked ? h('p', s.at ? T('النسخة مقفلة بكلمة سر.', 'The backup is locked with a password.') : T('لم يكتمل القفل بعد. اضغط «احفظ الآن» ليكتمل.', 'Locking is not finished. Press “Save now” to finish it.')) : '',
      s.shut && s.here ? wordForm(T('افتح', 'Unlock'), false, setWord) : '',
      s.missed ? h('p.warn', T(`ملفات لم تُنسخ: ${s.missed}. قد يكون القرص ممتلئاً، أو الملف أكبر مما يقبله.`, `${nFiles(s.missed)} could not be copied. The disk may be full, or a file may be larger than it accepts.`)) : '',
      s.same ? h('p.warn', T('هذا المكان على القرص نفسه الذي فيه كشكول. إذا تعطّل القرص ضاعت النسختان، إلا إذا كان المجلد يتزامن مع خدمة سحابية.', 'This is the same disk Kashkool is on. If it fails, both copies are lost, unless a cloud service syncs the folder.')) : '',
      h('p.muted', T('يحفظ كشكول نسخة تلقائياً كل ساعة إذا تغيّر شيء، ويحتفظ بنسخ آخر 30 يوماً وبالنسخ السابقة لكل صفحة.', 'Kashkool saves by itself every hour when something changed, and keeps the last 30 days and the earlier versions of each page.')),
      h('div.acts2', h('button.pri', { onclick: now, disabled: !s.here || s.shut }, T('احفظ الآن', 'Save now')), !s.locked && !s.shut ? h('button.tag', { onclick: () => newWord(false), disabled: !s.here }, T('اقفلها بكلمة سر', 'Lock with a password')) : '', s.locked && !s.shut ? h('button.tag', { onclick: () => newWord(true), disabled: !s.here }, T('غيّر كلمة السر', 'Change the password')) : '', h('button.tag', { onclick: pick }, T('غيّر المكان', 'Change the place')), h('button.tag', { title: T('تبقى النسخ المحفوظة في مكانها', 'The copies already saved stay there'), onclick: run('off', '', noPlace, () => host('backup', { off: 1 })) }, T('أوقفها', 'Turn off'))))
  }

  async function offer(arg) {
    const all = await host('backups', arg)
    if (!all) return // the folder window was closed
    const other = h('button.tag', { onclick: look({ pick: 1 }) }, T('ابحث في مكان آخر', 'Look in another place'))
    days.replaceChildren(h('h2', T('استرجاع من نسخة احتياطية', 'Restore from a backup')),
      h('p.muted', T('لا يحذف الاسترجاع شيئاً. تعود الصفحات الناقصة، ويبقى الأحدث من كل صفحة، وتجد الأقدم في «النسخ السابقة».', 'Restoring deletes nothing. Missing pages come back, the newest of each page stays, and the older one joins its earlier versions.')),
      all.length ? h('div.days', all.map(o => h('button', { onclick: back(o.n) }, h('span', fmtDate(new Date(o.day + 'T12:00'), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })), h('small', { dir: 'auto' }, o.here ? T('على هذا الجهاز، من دون الصور', 'On this computer, without pictures') : o.from), h('b', T('استرجع', 'Restore'))))) : h('p', T('لا توجد نسخ هنا.', 'There are no backups here.')),
      h('div.acts2', other))
  }
  const look = arg => run('look', '', () => T('تعذّرت قراءة هذا المكان.', 'Could not read that place.'), () => offer(arg))
  const back = (n, word) => run('restore', T('جارٍ استرجاع النسخة… لا تغلق كشكول.', 'Restoring. Do not close Kashkool.'), e => {
    if (e.message === 'password') {
      days.querySelector('.word')?.remove()
      const f = wordForm(T('استرجع', 'Restore'), false, w => back(n, w)())
      days.querySelector('.days').after(f)
      f.querySelector('input').focus()
      return word ? wrongWord() : T('هذه النسخة مقفلة. اكتب كلمة سرها.', 'This backup is locked. Type its password.')
    }
    // Some pages may be back already: what is on the screen must come from the disk again.
    sessionStorage.restored = '{"broken":1}'
    location.reload()
    return ''
  }, async () => {
    if (!(await flush()).every(Boolean)) throw Error('unsaved')
    sessionStorage.restored = JSON.stringify(await host('restore', { n, word }))
    location.reload()
    await new Promise(() => {}) // the page is on its way out
  })
  await draw()
  await offer({})
}

/** After a restore the app starts again from the disk, then says what came back. */
export function restored() {
  const r = JSON.parse(sessionStorage.restored ?? 'null')
  delete sessionStorage.restored
  if (!r) return
  if (r.broken) return toast(T('لم يكتمل الاسترجاع، ولم يُحذف شيء. تأكد أن القرص متصل ثم جرّب مرة أخرى.', 'The restore did not finish. Nothing was deleted. Check that the disk is connected and try again.'), { label: T('افتح', 'Open'), run: backupBox }, true)
  const said = [r.added && T(`صفحات عادت: ${r.added}`, `${nPages(r.added)} came back`), r.newer && T(`صفحات حلّت محلها نسخ أحدث: ${r.newer}`, `${nPages(r.newer)} replaced by a newer one`), r.older && T(`صفحات بقيت كما هي، ونسخها الأقدم في «النسخ السابقة»: ${r.older}`, `${nPages(r.older)} left as is, with the older one in earlier versions`), r.missed && T(`ملفات تعذّرت قراءتها: ${r.missed}`, `${nFiles(r.missed)} could not be read`)].filter(Boolean)
  toast(said.length ? said.join(T('، ', ', ')) + '.' : T('كل ما في النسخة موجود عندك.', 'Everything in that backup is already here.'), null, !!r.missed)
}
onHost('late', () => toast(T('لم تُحفظ نسخة احتياطية منذ أسبوع. وصّل القرص، أو غيّر المكان.', 'Nothing has been backed up for a week. Connect the disk, or change the place.'), { label: T('افتح', 'Open'), run: backupBox }, true))
