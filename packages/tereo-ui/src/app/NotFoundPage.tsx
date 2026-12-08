import { Button, Card, Centered, Col, Page } from "@kosmeo-ui/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMapSigns } from "@fortawesome/free-solid-svg-icons";
import { useLocation, useNavigate } from "react-router";

/** An unknown path, for a signed-in user or not. */
export const NotFoundPage = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  return (
    <Page padded maxWidth="narrow">
      <Centered>
        <Card
          padding="large"
          align="center"
          footer={
            <Col align="center">
              <Button
                variant="primary"
                fullWidth={false}
                onClick={() => navigate("/")}
              >
                Go home
              </Button>
            </Col>
          }
        >
          <Col size="md" align="center">
            <FontAwesomeIcon
              icon={faMapSigns}
              size="2x"
              className="t-not-found-icon"
            />
            <h1 className="t-not-found-title">Page not found</h1>
            <p className="t-not-found-path">
              Nothing lives at <code>{pathname}</code>.
            </p>
          </Col>
        </Card>
      </Centered>
    </Page>
  );
};
