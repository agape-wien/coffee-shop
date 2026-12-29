// Customizes a cart line: predefined option buttons, the free-text note and, for quantities
// above one, how many of the drinks it applies to. All edits are a local draft until Save.
// Nothing is preselected; reopening a line shows what it already has.
import { useState } from "react"
import { useTranslation } from "react-i18next"
import Alert from "@mui/material/Alert"
import Box from "@mui/material/Box"
import Button from "@mui/material/Button"
import Dialog from "@mui/material/Dialog"
import DialogActions from "@mui/material/DialogActions"
import DialogContent from "@mui/material/DialogContent"
import DialogTitle from "@mui/material/DialogTitle"
import TextField from "@mui/material/TextField"
import Typography from "@mui/material/Typography"
import AddIcon from "@mui/icons-material/Add"
import CheckIcon from "@mui/icons-material/Check"
import RemoveIcon from "@mui/icons-material/Remove"
import { localizedName, type DrinkOption, type OptionGroup } from "@coffee/shared"
import { sameChoice, type CartLine } from "../../stores/cartLines.js"

type Props = {
  line: CartLine
  groups: OptionGroup[]
  onClose: () => void
  onSave: (notes: string, options: DrinkOption[], count: number) => void
}

const CustomizeDialog = ({ line, groups, onClose, onSave }: Props) => {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? "en"
  const [notes, setNotes] = useState(line.notes)
  const [selected, setSelected] = useState<DrinkOption[]>(line.options)
  // null = "all", so the default follows the quantity instead of freezing it.
  const [count, setCount] = useState<number | null>(null)

  const isSelected = (id: string) => selected.some((o) => o.id === id)
  const offered = groups.flatMap((g) => g.options)
  // Picked earlier, then archived or switched off for this drink: dropped on save.
  const gone = selected.filter((s) => !offered.some((o) => o.id === s.id))

  // What Save would store: the selection minus anything no longer offered.
  const chosen = offered.filter((o) => isSelected(o.id))
  // Without a change there is nothing to split off, and a split would merge straight back.
  const changed = !sameChoice(line, notes.trim(), chosen)
  // Forget a picked number once the change is undone, or it would silently return with the next one.
  if (!changed && count !== null) setCount(null)
  const applyTo = changed ? Math.min(count ?? line.quantity, line.quantity) : line.quantity

  const toggle = (group: OptionGroup, option: DrinkOption) => {
    if (isSelected(option.id)) {
      setSelected(selected.filter((o) => o.id !== option.id))
      return
    }
    const others = group.rule === "SINGLE" ? selected.filter((o) => o.groupId !== group.id) : selected
    setSelected([...others, option])
  }

  const save = () => {
    onSave(notes.trim(), chosen, applyTo)
    onClose()
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ fontSize: "var(--fs-primary)", pb: 1 }}>{line.menuItem.name}</DialogTitle>
      <DialogContent>
        {gone.length > 0 && (
          <Alert severity="warning" sx={{ mb: 1.5, fontSize: "var(--fs-small)" }}>
            {t("order.removedOptions", { options: gone.map((o) => localizedName(o, lang)).join(", ") })}
          </Alert>
        )}
        {groups.map((group) => (
          <Box key={group.id} role="group" aria-label={localizedName(group, lang)} sx={{ mb: 2 }}>
            <Typography fontWeight="bold" sx={{ fontSize: "var(--fs-secondary)", mb: 0.5 }}>
              {localizedName(group, lang)}
            </Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
              {group.options.map((option) => {
                const on = isSelected(option.id)
                return (
                  <Button
                    key={option.id}
                    variant={on ? "contained" : "outlined"}
                    aria-pressed={on}
                    // A sold-out option that is already picked stays tappable so it can be removed.
                    disabled={!option.available && !on}
                    color={!option.available && on ? "error" : "primary"}
                    startIcon={on ? <CheckIcon /> : undefined}
                    onClick={() => toggle(group, option)}
                    sx={{ minWidth: 48, minHeight: 48, textTransform: "none", fontSize: "var(--fs-secondary)" }}
                  >
                    {localizedName(option, lang)}
                    {!option.available && ` (${t("order.soldOut")})`}
                  </Button>
                )
              })}
            </Box>
          </Box>
        ))}

        <TextField
          // Without option buttons the note is the only thing to do here, so open the keyboard;
          // with buttons the keyboard would cover them.
          autoFocus={groups.length === 0}
          fullWidth
          multiline
          rows={3}
          placeholder={t("order.notesPlaceholder")}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          inputProps={{ maxLength: 200, style: { fontSize: "var(--fs-secondary)" } }}
          sx={{ mt: 0.5 }}
        />

        {line.quantity > 1 && (
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 2, mt: 2 }}>
            <Button
              variant="outlined"
              aria-label={t("order.applyFewer")}
              disabled={!changed || applyTo <= 1}
              onClick={() => setCount(applyTo - 1)}
              sx={{ minWidth: 48, minHeight: 48, px: 0 }}
            ><RemoveIcon /></Button>
            <Typography data-testid="apply-to" fontWeight="bold" sx={{ fontSize: "var(--fs-secondary)" }}>
              {t("order.applyTo", { count: applyTo, total: line.quantity })}
            </Typography>
            <Button
              variant="outlined"
              aria-label={t("order.applyMore")}
              disabled={!changed || applyTo >= line.quantity}
              onClick={() => setCount(applyTo + 1)}
              sx={{ minWidth: 48, minHeight: 48, px: 0 }}
            ><AddIcon /></Button>
          </Box>
        )}
        {line.quantity > 1 && !changed && (
          <Typography color="text.secondary" textAlign="center" sx={{ fontSize: "var(--fs-small)", mt: 0.5 }}>
            {t("order.applyHint")}
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ minHeight: 48, fontSize: "var(--fs-secondary)" }}>
          {t("common.cancel")}
        </Button>
        <Button variant="contained" onClick={save} sx={{ minHeight: 48, fontSize: "var(--fs-secondary)" }}>
          {t("common.save")}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

export default CustomizeDialog
