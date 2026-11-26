import { Inbox } from 'lucide-react';

export default function EmptyState({ icon: Icon = Inbox, title, children, actions }) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon" aria-hidden="true">
        <Icon />
      </span>
      {title ? <p className="empty-state__title">{title}</p> : null}
      {children ? <p>{children}</p> : null}
      {actions ? <div>{actions}</div> : null}
    </div>
  );
}
