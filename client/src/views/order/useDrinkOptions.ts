import { getDrinkOptionGroups, type OptionGroup } from "@coffee/shared"
import { useMenuStore } from "../../stores/menuStore.js"

// Option groups currently offered for a menu item, from the live menu. Looked up by ID rather
// than from the cart's copy of the item, so management changes apply to lines already in the cart.
export const useDrinkOptions = (menuItemId: string): OptionGroup[] => {
  const snapshot = useMenuStore((s) => s.snapshot)
  for (const category of snapshot?.categories ?? []) {
    const item = category.items.find((i) => i.id === menuItemId)
    if (item) return getDrinkOptionGroups(snapshot!.optionGroups, category.optionGroupIds, item.excludedGroupIds)
  }
  return []
}
