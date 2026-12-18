import { getCollection, type CollectionEntry } from 'astro:content';

export function locales() {
  return [{ params: { locale: undefined } }, { params: { locale: 'he' } }];
}
export function pageFor<T extends { id: string }>(item: T) {
  const [lang, slug] = item.id.split('/');
  return { params: { locale: lang === 'he' ? 'he' : undefined, slug }, props: { item } };
}
export const localeFor = (he: boolean) => (he ? 'he' : 'en');
export const rootFor = (he: boolean) => (he ? '/he/' : '/');
export const slugOf = (item: { id: string }) => item.id.split('/')[1];
export const serviceOrder = [
  'custom-software',
  'mvp-development',
  'web-development',
  'app-development',
  'automation',
  'saas-development',
];
export const guideOrder = [
  'app-development-cost-israel',
  'custom-software-cost',
  'idea-to-app',
  'excel-to-software',
  'mvp-scope',
  'hiring-a-freelance-developer',
  'wordpress-or-custom',
  'course-registration',
  'automation-opportunities',
  'software-project-checklist',
  'first-saas-product',
  'academy-website',
];
export async function catalog(he: boolean) {
  const filter = (item: { id: string }) => item.id.startsWith(localeFor(he) + '/');
  const order = (list: string[]) => (a: { id: string }, b: { id: string }) =>
    list.indexOf(slugOf(a)) - list.indexOf(slugOf(b));
  const services = (await getCollection('services', filter)).sort(order(serviceOrder));
  const guides = (await getCollection('insights', filter)).sort(order(guideOrder));
  const root = rootFor(he);
  const link = (item: CollectionEntry<'services'> | CollectionEntry<'insights'>) =>
    root + item.collection + '/' + slugOf(item) + '/';
  return { services, guides, link, root };
}
export const toolsFor = (he: boolean) => [
  {
    slug: 'project-estimator',
    title: he ? 'מחשבון עלויות פיתוח' : 'App development cost calculator',
    description: he
      ? 'בחרו פלטפורמה ותכונות, הזינו תעריף שעתי ובדקו איך כל בחירה משפיעה על שעות הפיתוח והעלות המשוערת בשקלים.'
      : 'Choose a platform and features, set your own hourly rate and see how each decision affects development time and cost in shekels.',
    service: 'app-development',
  },
  {
    slug: 'project-brief',
    title: he ? 'מחולל מסמך אפיון' : 'Project brief builder',
    description: he
      ? 'נסחו מה המוצר צריך לעשות, למי הוא מיועד ואיך תדעו שהגרסה הראשונה מוכנה. הורידו מסמך אפיון שאפשר לערוך ולשלוח למפתח.'
      : 'Outline who will use your product, what it should do and how you’ll know it works. Download an editable brief to share with a developer.',
    service: 'mvp-development',
  },
  {
    slug: 'automation-roi',
    title: he ? 'מחשבון כדאיות לאוטומציה' : 'Automation ROI calculator',
    description: he
      ? 'חשבו כמה שעות עבודה אפשר לחסוך בשנה, מה תהיה התועלת אחרי עלויות הקמה ותחזוקה ומתי ההשקעה עשויה להחזיר את עצמה.'
      : 'Compare time saved with setup and running costs to estimate the first-year benefit and payback period of automating a recurring task.',
    service: 'automation',
  },
];
export const toolFor = (he: boolean, service: string) =>
  toolsFor(he)[
    service === 'automation'
      ? 2
      : ['mvp-development', 'saas-development', 'web-development'].includes(service)
        ? 1
        : 0
  ];
