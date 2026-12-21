import { BookOpen, Briefcase, Building2, Calendar, Camera, Car, ChartNoAxesColumn, Clapperboard, Coffee, Compass, Dumbbell, FileText, Film, Flag, Folder, Gamepad2, Gift, Globe, GraduationCap, Heart, House, Laptop, Leaf, Lightbulb, MapPin, Megaphone, Mic, Moon, Music, Palette, PanelsTopLeft, PenTool, Phone, Plane, Rocket, ShoppingCart, Smile, Sparkles, Star, TableProperties, Target, Trophy, Users, Utensils, Wallet, Wrench } from 'lucide'
import { COLORS, T, closePopup, h, icon, popup } from './util.js'
import { save, treeChanged } from './store.js'

export const ICONS = { star: Star, heart: Heart, flag: Flag, target: Target, rocket: Rocket, idea: Lightbulb, sparkles: Sparkles, trophy: Trophy, work: Briefcase, building: Building2, users: Users, megaphone: Megaphone, chart: ChartNoAxesColumn, wallet: Wallet, cart: ShoppingCart, globe: Globe, film: Film, clapper: Clapperboard, camera: Camera, mic: Mic, music: Music, palette: Palette, pen: PenTool, laptop: Laptop, study: GraduationCap, book: BookOpen, folder: Folder, calendar: Calendar, phone: Phone, wrench: Wrench, home: House, food: Utensils, coffee: Coffee, sport: Dumbbell, car: Car, plane: Plane, map: MapPin, compass: Compass, leaf: Leaf, moon: Moon, gift: Gift, game: Gamepad2, smile: Smile }
const NAMES = { star: T('نجمة', 'Star'), heart: T('قلب', 'Heart'), flag: T('علم', 'Flag'), target: T('هدف', 'Target'), rocket: T('صاروخ', 'Rocket'), idea: T('فكرة', 'Idea'), sparkles: T('لمعة', 'Sparkles'), trophy: T('كأس', 'Trophy'), work: T('عمل', 'Work'), building: T('مبنى', 'Building'), users: T('أشخاص', 'People'), megaphone: T('مكبّر صوت', 'Megaphone'), chart: T('رسم بياني', 'Chart'), wallet: T('محفظة', 'Wallet'), cart: T('تسوّق', 'Shopping'), globe: T('كرة أرضية', 'Globe'), film: T('فيلم', 'Film'), clapper: T('تصوير', 'Clapperboard'), camera: T('كاميرا', 'Camera'), mic: T('ميكروفون', 'Microphone'), music: T('موسيقى', 'Music'), palette: T('ألوان', 'Palette'), pen: T('قلم', 'Pen'), laptop: T('حاسوب', 'Laptop'), study: T('دراسة', 'Study'), book: T('كتاب', 'Book'), folder: T('مجلد', 'Folder'), calendar: T('تقويم', 'Calendar'), phone: T('هاتف', 'Phone'), wrench: T('أدوات', 'Tools'), home: T('بيت', 'Home'), food: T('طعام', 'Food'), coffee: T('قهوة', 'Coffee'), sport: T('رياضة', 'Sport'), car: T('سيارة', 'Car'), plane: T('سفر', 'Travel'), map: T('مكان', 'Place'), compass: T('بوصلة', 'Compass'), leaf: T('ورقة شجر', 'Leaf'), moon: T('قمر', 'Moon'), gift: T('هدية', 'Gift'), game: T('لعبة', 'Game'), smile: T('ابتسامة', 'Smile') }
export const typeIcon = t => ({ doc: FileText, board: PanelsTopLeft, table: TableProperties })[t] ?? FileText
export const pageIcon = p => ICONS[p?.icon] ?? typeIcon(p?.type)

/** One icon and colour per page, shown on its cards, in the sidebar and in search. */
export function pickIcon(at, p) {
  const set = o => { Object.assign(p, o); save(p, false); treeChanged(); draw() }
  const el = h('div.icons')
  const draw = () => el.replaceChildren(
    h('div.tints', Array.from({ length: 9 }, (_, k) => h('button.tint.k' + k + ((p.tint ?? 0) === k ? '.on' : ''), { type: 'button', title: k ? COLORS[k] : T('اللون الأصلي', 'Default colour'), 'aria-label': k ? COLORS[k] : T('اللون الأصلي', 'Default colour'), onclick: () => set({ tint: k || undefined }) }))),
    h('div.glyphs', h('button' + (p.icon ? '' : '.on'), { type: 'button', title: T('الأصلية', 'Default'), onclick: () => set({ icon: undefined }) }, icon(typeIcon(p.type), 20)),
      Object.entries(ICONS).map(([k, i]) => h('button' + (p.icon === k ? '.on' : ''), { type: 'button', title: NAMES[k], 'aria-label': NAMES[k], onclick: () => { set({ icon: k }); closePopup() } }, icon(i, 20)))))
  draw()
  popup(at, el)
}
