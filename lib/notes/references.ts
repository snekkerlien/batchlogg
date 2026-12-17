export function getNoteReferenceIds(
  mentions: Array<{ type: "recipe" | "batch" | "shared-recipe"; id: string }>
) {
  return {
    recipeIds: [...new Set(
      mentions.filter((mention) => mention.type === "recipe").map((mention) => mention.id)
    )],
    batchIds: [...new Set(
      mentions.filter((mention) => mention.type === "batch").map((mention) => mention.id)
    )],
  };
}
