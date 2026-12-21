export const ListVisibilities = {
  PUBLIC: 'public',
  PRIVATE: 'private',
} as const

export type ListVisibility = (typeof ListVisibilities)[keyof typeof ListVisibilities]

export const LIST_VISIBILITY_VALUES = Object.values(ListVisibilities) as [
  ListVisibility,
  ...ListVisibility[],
]
