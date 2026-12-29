import Box from "@mui/material/Box"
import Checkbox from "@mui/material/Checkbox"
import FormControlLabel from "@mui/material/FormControlLabel"
import Typography from "@mui/material/Typography"

type Props = {
  title: string
  hint?: string
  empty?: string
  groups: { id: string; label: string }[]
  isChecked: (id: string) => boolean
  onToggle: (id: string, checked: boolean) => void
}

// Option group tick list, used by the category dialog (switch on) and item dialog (opt out).
const GroupCheckboxes = ({ title, hint, empty, groups, isChecked, onToggle }: Props) => (
  <Box role="group" aria-label={title}>
    <Typography variant="subtitle2" color="text.secondary">{title}</Typography>
    {hint && <Typography variant="caption" color="text.secondary" display="block">{hint}</Typography>}
    {groups.length === 0 && empty && (
      <Typography variant="body2" color="text.secondary">{empty}</Typography>
    )}
    <Box sx={{ display: "flex", flexWrap: "wrap" }}>
      {groups.map((g) => (
        <FormControlLabel
          key={g.id}
          label={g.label}
          control={<Checkbox checked={isChecked(g.id)} onChange={(e) => onToggle(g.id, e.target.checked)} />}
        />
      ))}
    </Box>
  </Box>
)

export default GroupCheckboxes
