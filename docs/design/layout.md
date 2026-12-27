# Vitrum layout rules

Use these rules when adding a view or changing a shared component. Start with the narrowest parent that can contain the component. A wide window can still have a 264 px palette or a 250 px drawing stage.

| Surface                 | Expected behaviour                                                                                                                                                                                                                      |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Grid and flex rows      | Give the flexible column `minmax(0, 1fr)` and its text child `min-width: 0`. Use `border-box` for full-width elements with padding or borders. Include native input margins in the width budget.                                        |
| Material cards          | Reserve space for the swatch and actions. Stack actions in a separate column. Put name, product code and properties on separate lines. Wrap long identifiers with `overflow-wrap: anywhere`.                                            |
| Compact labels          | Keep quantities, warnings and actions readable. Use ellipsis only for secondary or repeated labels with the full value available in the control, title or detail view.                                                                  |
| Controls and toolbars   | Let buttons wrap as a group. Keep icons, close buttons and critical actions reachable. Compact secondary decoration first. Preserve accessible names when labels collapse to icons.                                                     |
| Dialogs                 | Bound the panel to the window. Keep header and footer visible while the body scrolls. Wrap footer actions. In very short windows allow the entire panel to scroll.                                                                      |
| Panels and canvas       | Set `min-height: 0` on flex children containing a scroller. Use container queries to separate overlay and zoom controls. Anchor popovers within the viewport and bound their height.                                                    |
| Tables and measurements | Keep column widths consistent between header and rows. Stack quote totals below line items when space is limited. Only the drawer may scroll across a wide table. Preserve physical width in calibration and scroll its own ruler area. |
| Long content            | Test unbroken names, filenames, product codes, notes, large counts and empty states. Avoid masking a sizing defect with blanket clipping, smaller type or reduced hit targets.                                                          |

## Regression check

Run `pnpm test:layout` from the repository root with Google Chrome installed. The script builds the browser version into a temporary directory, serves it on loopback and uses a disposable, headless browser profile. It leaves the desktop app and user projects alone.

The audit resizes each state to 1440 × 900, 1280 × 800, 1152 × 720, 1024 × 680 and 900 × 600. It inspects overflow after fonts load, checks the bounds of dialogs and actions, and checks for overlapping canvas controls. The generated inputs include an SVG, a small raster, long version notes and the built-in supplier catalogue.

For a new surface, add the interaction and an audit call in [the layout check](../../apps/desktop/layout.mjs). If overflow is intentional, limit the exemption to the owning element and explain how the user reaches the content. Check the children independently. Review representative screenshots for visual balance and text legibility. Geometry checks cannot establish either on their own.
