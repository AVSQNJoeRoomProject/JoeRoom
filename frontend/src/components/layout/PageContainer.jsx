const joinClasses = (...classes) => classes.filter(Boolean).join(" ");

export default function PageContainer({
  children,
  as: Root = "div",
  className = "",
  contentClassName = "",
  ...rootProps
}) {
  return (
    <Root
      {...rootProps}
      className={joinClasses("page-scroll-root", className)}
    >
      <div className="theme-banner" aria-hidden="true">
        <span className="theme-banner__mark" />
        <span className="theme-banner__copy">
          <span className="theme-banner__label" />
          <span className="theme-banner__detail" />
        </span>
      </div>
      <div className="theme-decor pointer-events-none" aria-hidden="true">
        <span className="theme-decor__field" />
        <span className="theme-decor__seasonal" />
        <span className="theme-decor__edge" />
      </div>
      <div className={joinClasses("page-container", contentClassName)}>
        {children}
      </div>
    </Root>
  );
}
