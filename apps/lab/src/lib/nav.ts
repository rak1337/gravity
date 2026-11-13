/** Navigation the app shell provides to labs: back to the map with the portal transition. */
type Go = (x: number, y: number) => void
let home: Go = () => {
  location.hash = '#/'
}
export const setHome = (go: Go) => {
  home = go
}
export const goHome = (x: number, y: number) => home(x, y)
