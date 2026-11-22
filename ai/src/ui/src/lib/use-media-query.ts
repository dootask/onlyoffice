import { useEffect, useState } from "react"

export const useMediaQuery = (text: string) => {
  const [matches, setMatches] = useState(() => window.matchMedia(text).matches)

  useEffect(() => {
    const query = window.matchMedia(text)
    const update = () => setMatches(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [text])

  return matches
}
