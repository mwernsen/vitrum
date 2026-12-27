# Glass collections and rendering

Choose **Collection → Oceanside** in the glass library or the painting palette. Search by code, name, pattern or finish. Editing a supplier card creates a personal copy. Painting copies the material into the project with its own ID, so a supplier update cannot recolour existing work.

## Coverage and limits

The [2026 product list](https://cdn.shopify.com/s/files/1/0306/4043/9428/files/2026_OG_Product_Code_List.pdf?v=1761843958) supplies 319 distinct sheet glass codes after deduplication across categories. Scope excludes accessories, historical inventory and online exclusives absent from this list. Codes identify materials for design and ordering. Always verify compatibility and stock with the supplier.

Colours approximate printed samples from the [illustrated catalogue](https://cdn.shopify.com/s/files/1/0306/4043/9428/files/OceansideGlassCatalog.pdf?v=1775591003). We matched 294 codes to swatches and used estimated colours for the remaining 25. Mixed sheets use two representative pigments with estimates for contrasting veins, including white wisps. Surface tags and translucency are visual interpretations. Iridescence approximates reflected colour using the local surface slope. The catalogue embeds 294 original product JPEGs from the illustrated catalogue, matched by code. These are Oceanside Compatible® product images, used as examples of the corresponding products under the [manufacturer’s image guidance](https://www.oceansideglass.com/pages/trademarks-permissions-page). The renderer samples the glass below the catalogue badge. The sample width defaults to an estimated 240 mm. These are uncalibrated catalogue reproductions without a measured white point or spectral data. The other 25 codes use procedural shading. Check physical samples under the intended lighting.

The [sheet collection](https://www.oceansideglass.com/collections/sheet-glass) provides nominal sizes. The adapter assumes 3 mm unless a thickness is coded. Sizes are planning defaults. Edit a copy to reflect actual stock and prices before nesting or purchasing.

## Adding another brand

Implement a supplier adapter returning Glass records in packages/ui/src/glass/catalogs and register it in that directory’s index. Keep name parsing and SKU conventions there. Set texture for relief, pattern and accentColor for pigment, grainMm for physical scale and finish for reflected light. Leave optional fields unset for ordinary glass. The editor preview uses core shading functions. Both WebGL views use the shared material shader with piece placement in millimetres. Keep these implementations in sync when extending the model. Test unique codes, library round trips and rendered examples.

## Photographs and light

For any supplier, upload a cropped, evenly backlit, white-balanced swatch and enter the photographed width in millimetres. Measure the photographed area, which may be smaller than the sheet. Both previews preserve its aspect ratio. Leave the width blank for a personal swatch that should contribute only luminance. Older projects retain their saved glass. Reapply a catalogue sheet to pick up a newer photo.

Glass and Sunlight share simulated room and window reflections, a refractive index of 1.52, and thickness-dependent shading near the seams. Under Sunlight → Lighting, choose Panel, Wall or Floor. Projection uses the visible panel, solar direction and a virtual receiver with approximate dimensions. Zoom out if the projection is cropped. Use Panel to return to the glass. These are visual previews, unsuitable for measuring illuminance or planning exact shadow positions.
