import type { db as Db } from '../../client.js'
import { occasionTypes, occasionTypeTranslations } from './occasion-types.schema.js'

const OCCASION_TYPE_FIXTURES = [
  { slug: 'wedding', emoji: '💍', sortOrder: 10 },
  { slug: 'birth', emoji: '👶', sortOrder: 20 },
  { slug: 'birthday', emoji: '🎂', sortOrder: 30 },
  { slug: 'first-apartment', emoji: '🏠', sortOrder: 40 },
  { slug: 'other', emoji: '🎁', sortOrder: 50 },
] as const

const TRANSLATION_FIXTURES = [
  { slug: 'wedding', fr: 'Mariage', en: 'Wedding' },
  { slug: 'birth', fr: 'Naissance', en: 'Birth' },
  { slug: 'birthday', fr: 'Anniversaire', en: 'Birthday' },
  { slug: 'first-apartment', fr: 'Premier appartement', en: 'First apartment' },
  { slug: 'other', fr: 'Autre', en: 'Other' },
] as const

const FRENCH_INTRO_BY_SLUG: Partial<Record<string, string>> = {
  birth: [
    "Une liste de naissance aide vos proches à offrir ce qui vous servira vraiment, au lieu du cinquième pyjama en taille naissance. Les listes ci-dessous ont été composées cadeau par cadeau : l'essentiel des premiers mois, des idées responsables, et quelques attentions pour les parents.",
    'Parcourez-les telles quelles, piochez quelques cadeaux, ou reprenez une liste entière pour démarrer la vôtre en deux minutes. Vos invités réservent sans créer de compte, et la surprise reste entière.',
  ].join('\n\n'),
  wedding: [
    "Une liste de mariage dit à vos invités ce qui vous ferait vraiment plaisir, qu'il s'agisse de belle vaisselle ou de tout autre chose. Les listes ci-dessous ont été composées cadeau par cadeau : la table des grands jours, le voyage de noces, et des idées pour les couples déjà bien équipés.",
    "Parcourez-les telles quelles, piochez quelques cadeaux, ou reprenez une liste entière pour démarrer la vôtre. Vos invités réservent sans créer de compte, et personne n'offre deux fois la même chose.",
  ].join('\n\n'),
  birthday: [
    "Une liste d'anniversaire évite les cadeaux en double et les « je ne sais pas quoi t'offrir ». Les listes ci-dessous ont été composées cadeau par cadeau : des idées pour un âge rond, pour les petits budgets, et pour les personnes qui ont déjà tout.",
    'Parcourez-les telles quelles, piochez quelques cadeaux, ou reprenez une liste entière pour démarrer la vôtre. Vos proches réservent sans créer de compte, et la surprise reste entière.',
  ].join('\n\n'),
  'first-apartment': [
    'Une liste de crémaillère aide vos proches à équiper votre nouveau chez-vous sans vous offrir une troisième bouilloire. Les listes ci-dessous ont été composées cadeau par cadeau : la cuisine de base, de quoi recevoir dès le premier soir, et quelques plantes pour réchauffer les lieux.',
    'Parcourez-les telles quelles, piochez quelques cadeaux, ou reprenez une liste entière pour démarrer la vôtre. Vos invités réservent sans créer de compte, et chacun trouve un cadeau à son budget.',
  ].join('\n\n'),
}

export async function seedOccasionTypes(db: typeof Db): Promise<void> {
  const inserted = await db
    .insert(occasionTypes)
    .values(OCCASION_TYPE_FIXTURES.map((fixture) => ({ ...fixture })))
    .onConflictDoNothing()
    .returning({ id: occasionTypes.id, slug: occasionTypes.slug })

  const rows = await db.query.occasionTypes.findMany({
    columns: { id: true, slug: true },
  })

  const slugToId = new Map(rows.map((row) => [row.slug, row.id]))

  const translationValues = TRANSLATION_FIXTURES.flatMap((fixture) => {
    const id = slugToId.get(fixture.slug)
    if (!id) return []
    return [
      {
        occasionTypeId: id,
        locale: 'fr' as const,
        label: fixture.fr,
        intro: FRENCH_INTRO_BY_SLUG[fixture.slug] ?? null,
      },
      { occasionTypeId: id, locale: 'en' as const, label: fixture.en },
    ]
  })

  if (translationValues.length > 0) {
    await db.insert(occasionTypeTranslations).values(translationValues).onConflictDoNothing()
  }

  console.log(`  occasion_types ${String(inserted.length)} rows`)
}
