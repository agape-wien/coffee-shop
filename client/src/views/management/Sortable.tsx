// Drag and drop reordering for management lists. dnd-kit instead of HTML5 drag events because
// those do not fire for touch. Only the handle starts a drag, so the rest of a row stays
// scrollable and tappable. Keyboard: focus the handle, Space, arrow keys, Space.
import type { ReactNode } from "react"
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core"
import {
  SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import Box from "@mui/material/Box"
import IconButton from "@mui/material/IconButton"
import DragIndicatorIcon from "@mui/icons-material/DragIndicator"

export const SortableList = ({ ids, onReorder, children }: {
  ids: string[]
  onReorder: (ids: string[]) => void
  children: ReactNode
}) => {
  const sensors = useSensors(
    // Pointer events cover mouse, touch and pen. The distance keeps a plain tap from dragging.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const end = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    onReorder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))))
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>{children}</SortableContext>
    </DndContext>
  )
}

export const SortableRow = ({ id, label, children }: {
  id: string
  label: string
  children: (handle: ReactNode) => ReactNode
}) => {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id })
  const handle = (
    <IconButton
      ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={label}
      // touchAction none: otherwise the browser takes a finger drag on the handle as a scroll.
      sx={{ width: 48, height: 48, cursor: "grab", touchAction: "none" }}
    >
      <DragIndicatorIcon />
    </IconButton>
  )
  return (
    <Box
      ref={setNodeRef}
      sx={{ position: "relative", zIndex: isDragging ? 1 : 0, bgcolor: "background.paper" }}
      // Translate only: scaling would squash group cards of different heights.
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {children(handle)}
    </Box>
  )
}
