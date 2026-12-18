import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const work = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/work' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      summary: z.string(),
      description: z.string(),
      industry: z.string(),
      role: z.string(),
      tools: z.array(z.string()),
      url: z.url(),
      photo: image(),
      photoAlt: z.string(),
      mobile: image(),
      desktop: image(),
      detail: image(),
      detailAlt: z.string(),
    }),
});

const summary = { title: z.string().min(3), description: z.string().min(20) };
const services = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/services' }),
  schema: z.object({
    ...summary,
    short: z.string(),
    intro: z.string(),
    faq: z.array(z.object({ question: z.string(), answer: z.string() })).min(1),
  }),
});
const insights = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/insights' }),
  schema: z.object({ ...summary, service: z.string() }),
});
export const collections = { work, services, insights };
