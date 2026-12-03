import { FleetTable } from '../components/fleet/FleetTable'
import { RouteMap } from '../components/map/RouteMap'

/** Table above, map below, so it fits the docked centre area at any width. */
export function FleetPage() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-[1.2]">
        <FleetTable />
      </div>
      <div className="relative min-h-[200px] min-w-0 flex-1 border-t border-steel-200">
        <RouteMap />
      </div>
    </div>
  )
}
