# Glass collections and rendering

Choose **Collection → Oceanside** in the glass library or the painting palette. Search by code, name, pattern or finish. Editing a supplier card creates a personal copy. Painting copies the material into the project with its own ID, so a supplier update cannot recolour existing work.

## Coverage and limits

The [2026 product list](https://cdn.shopify.com/s/files/1/0306/4043/9428/files/2026_OG_Product_Code_List.pdf?v=1761843958) supplies 319 distinct sheet glass codes after deduplication across categories. Scope excludes accessories, historical inventory and online exclusives absent from this list. Codes identify materials for design and ordering. Always verify compatibility and stock with the supplier.

Colours approximate printed samples from the [illustrated catalogue](https://cdn.shopify.com/s/files/1/0306/4043/9428/files/OceansideGlassCatalog.pdf?v=1775591003). We matched 294 codes to swatches and used estimated colours for the remaining 25. Mixed sheets use two representative pigments with estimates for contrasting veins, including white wisps. Surface tags and translucency are visual interpretations. Iridescence approximates reflected colour using the local surface slope. No spectral measurements or exact sheet photographs are included. Check physical samples under the intended lighting.

The [sheet collection](https://www.oceansideglass.com/collections/sheet-glass) provides nominal sizes. The adapter assumes 3 mm unless a thickness is coded. Sizes are planning defaults. Edit a copy to reflect actual stock and prices before nesting or purchasing.

## Adding another brand

Implement a supplier adapter returning Glass records in packages/ui/src/glass/catalogs and register it in that directory’s index. Keep name parsing and SKU conventions there. Set texture for relief, pattern and accentColor for pigment, grainMm for physical scale and finish for reflected light. Leave optional fields unset for ordinary glass. The editor preview uses core shading functions. Both WebGL views use the shared material shader with piece placement in millimetres. Keep these implementations in sync when extending the model. Test unique codes, library round trips and rendered examples.
