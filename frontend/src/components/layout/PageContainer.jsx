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
      <div className={joinClasses("page-container", contentClassName)}>
        {children}
      </div>
    </Root>
  );
}
