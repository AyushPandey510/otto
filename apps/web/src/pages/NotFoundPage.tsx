import { Link } from 'react-router-dom'
import { Empty } from '../components/ui'

export default function NotFoundPage() {
  return <Empty pose="search" title="This page wandered off" actions={<Link className="btn btn-p" to="/">Back to my vault</Link>}>Otto looked everywhere but couldn't find it. The link may be old or mistyped.</Empty>
}
