import { Navigate, useLocation } from 'react-router'

/** /commander → the commander browser lives on /discover (keeps the query string). */
export default function CommanderBrowse() {
  const { search } = useLocation()
  return <Navigate to={`/discover${search}`} replace />
}
