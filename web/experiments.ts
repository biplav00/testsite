// A/B experiments. Each visitor gets a variant once, kept in a cookie. Tests pin one with ?exp=home_hero:b or by setting the cookie.
export const EXPERIMENTS = { home_hero: ['a', 'b'], add_button: ['a', 'b'] } as const;
export type Experiment = keyof typeof EXPERIMENTS;

const read = (name: Experiment) => document.cookie.match(new RegExp(`(?:^|; )exp_${name}=([a-z])`))?.[1];
export const pinVariant = (name: Experiment, value: string) => { document.cookie = `exp_${name}=${value}; path=/; max-age=${30 * 86400}; samesite=lax`; };
export const variant = (name: Experiment) => read(name) ?? 'a';

export function assignVariants() {
  const pinned = new URLSearchParams(location.search).get('exp')?.split(',').map((p) => p.split(':')) ?? [];
  for (const [name, values] of Object.entries(EXPERIMENTS) as [Experiment, readonly string[]][]) {
    const pin = pinned.find(([n]) => n === name)?.[1];
    if (pin && values.includes(pin)) pinVariant(name, pin);
    else if (!values.includes(read(name) ?? '')) pinVariant(name, values[Math.floor(Math.random() * values.length)]);
  }
  // Lets a test see which variant it got.
  document.body.dataset.experiments = Object.keys(EXPERIMENTS).map((n) => `${n}:${variant(n as Experiment)}`).join(' ');
}
