'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useLoadScript, GoogleMap, Marker, InfoWindow } from "@react-google-maps/api"
import { Location, Filters } from './types'
import { PLACE_TYPES, DIETARY_OPTIONS, BUILDINGS, BUILDING_COORDINATES } from './constants'
import FilterDropdown from './FilterDropdown'
import LocationInfoWindow from './LocationInfoWindow'

const DEFAULT_MAP_CENTER = { lat: 43.6629, lng: -79.3957 }
const DEFAULT_MAP_ZOOM = 15
const SELECTED_LOCATION_ZOOM = DEFAULT_MAP_ZOOM + 2 / 3

// Calculate distance between two coordinates in meters
const calculateDistance = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
    const R = 6371e3 // Earth's radius in meters
    const φ1 = lat1 * Math.PI / 180
    const φ2 = lat2 * Math.PI / 180
    const Δφ = (lat2 - lat1) * Math.PI / 180
    const Δλ = (lng2 - lng1) * Math.PI / 180

    const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
        Math.cos(φ1) * Math.cos(φ2) *
        Math.sin(Δλ / 2) * Math.sin(Δλ / 2)
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))

    return R * c
}

// Check if location is within 200m of any selected building
const isNearby = (location: Location, selectedBuildings: string[]): boolean => {
    if (selectedBuildings.length === 0) return true

    return selectedBuildings.some(building => {
        const buildingCoords = BUILDING_COORDINATES[building]
        if (!buildingCoords) return false

        const distance = calculateDistance(
            location.position.lat,
            location.position.lng,
            buildingCoords.lat,
            buildingCoords.lng
        )

        return distance <= 200 // Within 200 meters
    })
}

export default function MapView() {
    const mapsKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY ?? ""
    const { isLoaded, loadError } = useLoadScript({ googleMapsApiKey: mapsKey })

    const [locations, setLocations] = useState<Location[]>([])
    const [selectedLocation, setSelectedLocation] = useState<Location | null>(null)
    const [filters, setFilters] = useState<Filters>({
        types: [], dietary: [], nearBuildings: []
    })
    const [openDropdown, setOpenDropdown] = useState<string | null>(null)
    const [map, setMap] = useState<google.maps.Map | null>(null)
    const [userLocation, setUserLocation] = useState<{ lat: number, lng: number } | null>(null)
    const previousMapView = useRef<{ center: { lat: number, lng: number }, zoom: number } | null>(null)

    const filteredLocations = useMemo(() =>
        locations.filter(location => {
            if (filters.types.length > 0 && !filters.types.some(type => location.type.includes(type))) return false
            if (filters.dietary.length > 0 && !filters.dietary.some(dietary => location.dietary.includes(dietary))) return false
            if (filters.nearBuildings.length > 0 && !isNearby(location, filters.nearBuildings)) return false
            return true
        }), [filters, locations]
    )

    useEffect(()=> { //takes in nothing, does whatever is below
        fetch('/locations.json').then( res => res.json()).then(data => {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const mappedLocations = data.map((loc :any) => ({
                id: loc.id,
                name: loc.name,
                address: loc.address,
                position: { lat: loc.lat, lng: loc.lng },
                type: loc.type ? loc.type.toLowerCase().split(',').map((s: string) => s.trim()) : [],
                dietary: [],
                nearBuildings: [],
                website: loc.url || ''
                })
            )
            setLocations(mappedLocations)
        })
        }, [])

    // Get the user's location for the map center and user marker
    useEffect(() => {
        if (!isLoaded) return

        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    setUserLocation({
                        lat: position.coords.latitude,
                        lng: position.coords.longitude
                    })
                },
                (error) => {
                    console.error("Geolocation error:", error)
                }
            )
        } else {
            console.error("Geolocation not supported")
        }
    }, [isLoaded])

    // Pan to user location when found
    useEffect(() => {
        if (userLocation && map) {
            map.panTo(userLocation)
        }
    }, [userLocation, map])

    const toggleFilter = (category: keyof Filters, value: string | number) => {
        setFilters(prev => {
            const current = prev[category] as (string | number)[]
            return { ...prev, [category]: current.includes(value) ? current.filter(item => item !== value) : [...current, value] }
        })
    }

    const toggleDropdown = (dropdown: string) => setOpenDropdown(openDropdown === dropdown ? null : dropdown)

    const handleLocationSelect = (location: Location) => {
        if (map) {
            if (!selectedLocation) {
                const center = map.getCenter()
                const zoom = map.getZoom()
                if (center && zoom !== undefined) {
                    previousMapView.current = {
                        center: { lat: center.lat(), lng: center.lng() },
                        zoom
                    }
                }
            }
            map.setZoom(SELECTED_LOCATION_ZOOM)
            map.panTo(location.position)
        }
        setSelectedLocation(location)
    }

    const handleLocationClose = useCallback(() => {
        setSelectedLocation(null)

        const viewToRestore = previousMapView.current
        previousMapView.current = null

        if (!map) return

        if (viewToRestore) {
            map.panTo(viewToRestore.center)
            map.setZoom(viewToRestore.zoom)
        } else {
            map.panTo(userLocation || DEFAULT_MAP_CENTER)
            map.setZoom(DEFAULT_MAP_ZOOM)
        }
    }, [map, userLocation])

    useEffect(() => {
        if (selectedLocation && !filteredLocations.some(location => location.id === selectedLocation.id)) {
            handleLocationClose()
        }
    }, [filteredLocations, handleLocationClose, selectedLocation])

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (openDropdown && !(event.target as Element).closest('.relative')) {
                setOpenDropdown(null)
            }
        }
        if (openDropdown) {
            document.addEventListener('mousedown', handleClickOutside)
            return () => document.removeEventListener('mousedown', handleClickOutside)
        }
    }, [openDropdown])

    if (loadError) return <div className="text-red-600">Google Maps failed to load. {String(loadError.message || loadError.name)}</div>
    if (!isLoaded) return <div>Loading map…</div>

    return (
        <div className="w-full">
            <div className="mb-4">
                <div className="text-sm font-medium text-black mb-2">Filters</div>
                <div className="flex flex-wrap gap-2">
                    <FilterDropdown category="types" label="Place Type" options={PLACE_TYPES} displayTransform={(val) => String(val).replace('-', ' ')} isOpen={openDropdown === 'types'} filters={filters} onToggle={toggleFilter} onToggleDropdown={toggleDropdown} />
                    <FilterDropdown category="dietary" label="Dietary" options={DIETARY_OPTIONS} displayTransform={(val) => String(val).replace('-', ' ')} isOpen={openDropdown === 'dietary'} filters={filters} onToggle={toggleFilter} onToggleDropdown={toggleDropdown} />
                    <FilterDropdown category="nearBuildings" label="Within 200m of" options={BUILDINGS} displayTransform={(val) => String(val).replace('-', ' ')} isOpen={openDropdown === 'nearBuildings'} filters={filters} onToggle={toggleFilter} onToggleDropdown={toggleDropdown} />
                </div>
            </div>

            <div className="flex gap-6">
                <div className="flex-1">
                    <GoogleMap
                        mapContainerStyle={{ width: "100%", height: "600px" }}
                        center={userLocation || DEFAULT_MAP_CENTER}
                        zoom={DEFAULT_MAP_ZOOM}
                        options={{ clickableIcons: false }}
                        onLoad={(map) => setMap(map)}
                    >
                        {/* Show User Location Marker */}
                        {userLocation && (
                            <Marker
                                position={userLocation}
                                icon={{
                                    path: google.maps.SymbolPath.CIRCLE,
                                    scale: 7,
                                    fillColor: "#4285F4",
                                    fillOpacity: 1,
                                    strokeColor: "white",
                                    strokeWeight: 2,
                                }}
                                title="You are here"
                                zIndex={999}
                            />
                        )}

                        {filteredLocations.map((location) => (
                            <Marker key={location.id} position={location.position} onClick={() => handleLocationSelect(location)} />
                        ))}
                        {selectedLocation && (
                            <InfoWindow
                                position={selectedLocation.position}
                                options={{
                                    pixelOffset: new google.maps.Size(0, -45),
                                    disableAutoPan: true
                                }}
                                onCloseClick={handleLocationClose}
                            >
                                <LocationInfoWindow location={selectedLocation} />
                            </InfoWindow>
                        )}
                    </GoogleMap>
                </div>

                {/* Location List - Scrollable sidebar */}
                <div className="w-80 h-[600px] overflow-y-auto pr-3">
                    <div className="sticky top-0 z-10 flex items-center bg-white pb-3 mb-6">
                        <h2 className="flex h-9 shrink-0 items-center text-[26px] font-semibold leading-none text-black">All Locations</h2>
                        <div className="flex flex-1 justify-center">
                            <div className="flex h-9 flex-col justify-center rounded-md border border-gray-200 bg-gray-100 px-2 text-center text-[10px] font-medium leading-tight text-gray-500">
                                <span>Select a location</span>
                                <span>to see more details</span>
                            </div>
                        </div>
                    </div>
                    <div className="divide-y divide-gray-200/70">
                    {filteredLocations.length === 0 ? (
                        <p className="py-4 text-sm text-gray-500">No locations match these filters.</p>
                    ) : filteredLocations.map((location) => (
                        <div key={location.id} className="py-4 first:pt-0 last:pb-0">
                            <button
                                onClick={() => handleLocationSelect(location)}
                                className="text-left hover:text-blue-600 cursor-pointer w-full"
                            >
                                {/* dangerouslySetInnerHTML forces React to render special characters like &#8217; properly */}
                                <h3 className="text-lg font-semibold text-black">
                                    <span aria-hidden="true">📍 </span>
                                    <span dangerouslySetInnerHTML={{ __html: location.name }} />
                                </h3>
                            </button>
                            <p className="mt-1 text-gray-600 text-sm truncate w-full">{location.address}</p>
                        </div>
                    ))}
                    </div>
                </div>
            </div>
        </div>
    )
}