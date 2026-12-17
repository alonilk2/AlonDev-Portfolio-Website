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

export const collections = { work };
