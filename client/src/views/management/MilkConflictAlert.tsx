import Alert from "@mui/material/Alert"
import Box from "@mui/material/Box"
import Button from "@mui/material/Button"
import { useTranslation } from "react-i18next"
import { localizedName, type MilkConflict } from "@coffee/shared"

// Explains a refused change: some drinks would get two milk groups. With onHide, offers to
// apply the change and hide one of the groups on exactly those drinks.
const MilkConflictAlert = ({ conflict, onHide }: {
  conflict: MilkConflict
  onHide?: (groupId: string) => void
}) => {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? "en"
  return (
    <Alert severity="error" sx={{ mb: 1 }}>
      {t("management.milk.conflict", { drinks: conflict.items.join(", ") })}
      {onHide ? (
        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 1, mt: 1 }}>
          {conflict.groups.map((g) => (
            <Button key={g.id} variant="outlined" color="inherit" sx={{ minHeight: 48 }} onClick={() => onHide(g.id)}>
              {t("management.milk.hideOn", { group: localizedName(g, lang) })}
            </Button>
          ))}
        </Box>
      ) : ` ${t("management.milk.untickOne")}`}
    </Alert>
  )
}

export default MilkConflictAlert
